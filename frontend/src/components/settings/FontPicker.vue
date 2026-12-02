<script setup lang="ts">
// One font picker (UI or reading axis): a select grouped by source — bundled /
// system / downloaded — with a "+ add font…" entry that reveals an inline
// add-by-URL field. Paste a direct font URL (e.g. a GitHub release .ttf/.otf)
// and the backend auto-detects the family name; if it can't (woff2), it asks
// for a name. A downloaded font selected here gets a delete button.

import { computed, nextTick, onBeforeUnmount, ref } from "vue";
import { useI18n } from "vue-i18n";
import * as api from "../../api";
import { useUi } from "../../stores/ui";
import { resolveReaderFont, resolveUiFont, SYSTEM_FONTS } from "../../lib/fonts";
import { reportError } from "../../stores/toasts";
import Icon from "../Icon.vue";
import SettingsRow from "./SettingsRow.vue";

const props = withDefaults(
  defineProps<{
    axis: "ui" | "reader";
    label: string;
    desc: string;
    /** Whether to show a line set in the chosen face. Off where the page
     *  already shows that face in a sample of its own — two samples of the
     *  same type, at different sizes and in different words, is not twice the
     *  information.
     *
     *  The default has to be spelled out: Vue casts a Boolean-typed prop, so
     *  an absent one arrives as `false` rather than as undefined, and every
     *  caller that did not mention it would lose its sample. */
    sample?: boolean;
  }>(),
  { sample: true },
);
const { t } = useI18n();
const ui = useUi();

const ADD = "__add__"; // sentinel select value

const value = computed(() => (props.axis === "ui" ? ui.uiFont : ui.readerFont));
const defaultVal = computed(() => (props.axis === "ui" ? "default" : "sans"));
const isNonDefault = computed(() => value.value !== defaultVal.value);
const setValue = (v: string) => (props.axis === "ui" ? ui.setUiFont(v) : ui.setReaderFont(v));

const forAxis = (a: string) => a === props.axis || a === "both";
const installed = computed(() => ui.installedFonts.filter((f) => forAxis(f.axis)));
const totalFontCount = computed(
  () => (props.axis === "ui" ? 1 : 3) + SYSTEM_FONTS.length + installed.value.length,
);

const selectedDownloadId = computed(() =>
  value.value.startsWith("downloaded:") ? value.value.slice(11) : null,
);
const canDelete = computed(
  () =>
    selectedDownloadId.value != null &&
    installed.value.some((f) => f.id === selectedDownloadId.value),
);

const preview = computed(() =>
  props.axis === "ui"
    ? resolveUiFont(value.value, ui.installedFonts) ?? "var(--ui)"
    : resolveReaderFont(value.value, ui.installedFonts).stack,
);

const selectRef = ref<HTMLSelectElement | null>(null);
const adding = ref(false);
const addUrl = ref("");
const addName = ref("");
const needName = ref(false);
const progress = ref<number | null>(null);
let activeDownload: api.StreamHandle | null = null;

function onSelect(e: Event) {
  const v = (e.target as HTMLSelectElement).value;
  if (v === ADD) {
    adding.value = true;
    // The sentinel isn't a real value — snap the control back to the current one.
    nextTick(() => selectRef.value && (selectRef.value.value = value.value));
  } else {
    setValue(v);
  }
}

async function refreshInstalled() {
  try {
    ui.setInstalledFonts(await api.listInstalledFonts());
  } catch {
    /* keep the current list */
  }
}

function cancelAdd() {
  adding.value = false;
  addUrl.value = "";
  addName.value = "";
  needName.value = false;
}

async function addFont() {
  const url = addUrl.value.trim();
  if (!url || progress.value != null) return;
  if (needName.value && !addName.value.trim()) return;
  progress.value = 0;
  const handle = api.addCustomFont(url, needName.value ? addName.value.trim() : "", "both", (p) => {
    progress.value = p.total > 0 ? Math.min(100, Math.round((p.received / p.total) * 100)) : 0;
  });
  activeDownload = handle;
  try {
    await handle;
    await refreshInstalled();
    const f = ui.installedFonts.find((x) => x.source === url);
    if (f) setValue(`downloaded:${f.id}`);
    cancelAdd();
  } catch (e) {
    // woff2 / unreadable name table → ask the user for the family name and retry.
    if ((e as { code?: string })?.code === "fontNeedsFamily") needName.value = true;
    else reportError(e);
  } finally {
    if (activeDownload === handle) activeDownload = null;
    progress.value = null;
  }
}

async function deleteSelected() {
  const id = selectedDownloadId.value;
  if (id == null) return;
  try {
    await api.deleteFont(id);
  } catch (e) {
    reportError(e);
  }
  const token = `downloaded:${id}`;
  if (ui.uiFont === token) ui.setUiFont("default");
  if (ui.readerFont === token) ui.setReaderFont("sans");
  await refreshInstalled();
}

onBeforeUnmount(() => {
  activeDownload?.cancel();
  activeDownload = null;
});
</script>

<template>
  <SettingsRow :label="label" :desc="desc" v-slot="{ ariaLabel }">
    <div class="font-pick">
      <span class="font-pick-count" aria-hidden="true">{{ totalFontCount }}</span>
      <select
        ref="selectRef"
        class="s-select"
        :value="value"
        :aria-label="ariaLabel"
        @change="onSelect"
      >
        <optgroup :label="t('settings.fonts.bundled')">
          <option v-if="axis === 'ui'" value="default">{{ t("settings.fonts.appDefault") }}</option>
          <template v-else>
            <option value="serif">{{ t("settings.reading.serif") }}</option>
            <option value="sans">{{ t("settings.reading.sans") }}</option>
            <option value="hyperlegible">{{ t("settings.reading.hyperlegible") }}</option>
          </template>
        </optgroup>
        <optgroup :label="t('settings.fonts.system')">
          <option v-for="f in SYSTEM_FONTS" :key="f" :value="`system:${f}`">{{ f }}</option>
        </optgroup>
        <optgroup v-if="installed.length" :label="t('settings.fonts.downloaded')">
          <option v-for="f in installed" :key="f.id" :value="`downloaded:${f.id}`">{{ f.label }}</option>
        </optgroup>
        <optgroup :label="t('settings.fonts.add')">
          <option :value="ADD">+ {{ t("settings.fonts.addByUrl") }}</option>
        </optgroup>
      </select>
      <button
        v-if="isNonDefault"
        type="button"
        class="font-pick-reset"
        :title="t('settings.reading.reset')"
        :aria-label="t('settings.reading.reset')"
        @click="setValue(defaultVal)"
      >
        <Icon name="refresh" :size="12" />
      </button>
      <button
        type="button"
        v-if="canDelete"
        class="font-pick-del"
        :title="t('common.delete')"
        :aria-label="t('common.delete')"
        @click="deleteSelected"
      >
        <Icon name="trash" :size="14" />
      </button>
    </div>
  </SettingsRow>

  <div v-if="adding" class="font-add">
    <input
      class="s-input"
      v-model="addUrl"
      :placeholder="t('settings.fonts.urlPlaceholder')"
      :aria-label="t('settings.fonts.urlPlaceholder')"
      @keydown.enter="addFont"
    />
    <input
      v-if="needName"
      class="s-input"
      v-model="addName"
      :placeholder="t('settings.fonts.familyPlaceholder')"
      :aria-label="t('settings.fonts.familyPlaceholder')"
      @keydown.enter="addFont"
    />
    <p v-if="needName" class="font-add-hint">{{ t("settings.fonts.needName") }}</p>
    <div class="font-add-actions">
      <button type="button" class="s-btn" @click="cancelAdd">{{ t("common.cancel") }}</button>
      <button type="button" class="s-btn primary" :disabled="!addUrl.trim() || progress != null" @click="addFont">
        {{ progress != null ? `${progress}%` : t("settings.fonts.add") }}
      </button>
    </div>
  </div>

  <p v-if="sample" class="font-preview" :style="{ fontFamily: preview }">
    {{ axis === "ui" ? t("settings.fonts.previewUi") : t("settings.fonts.previewReader") }}
  </p>
</template>
