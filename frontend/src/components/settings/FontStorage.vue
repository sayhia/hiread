<script setup lang="ts">
// Downloaded fonts as managed assets: total disk used, each font's size + which
// axis uses it + delete, and a "remove unused" cleanup. Choosing a font lives in
// Reading; this is the storage/asset side (sits with the DB/cache controls).

import { computed, onMounted } from "vue";
import { useI18n } from "vue-i18n";
import * as api from "../../api";
import { useUi } from "../../stores/ui";
import { reportError, toast } from "../../stores/toasts";
import { formatBytes } from "./helpers";
import Icon from "../Icon.vue";

const { t } = useI18n();
const ui = useUi();

onMounted(refresh);
async function refresh() {
  try {
    ui.setInstalledFonts(await api.listInstalledFonts());
  } catch {
    /* keep the current list */
  }
}

const fonts = computed(() => ui.installedFonts);
const totalBytes = computed(() => fonts.value.reduce((n, f) => n + (f.bytes || 0), 0));

function usedBy(id: string): ("ui" | "reader")[] {
  const out: ("ui" | "reader")[] = [];
  if (ui.uiFont === `downloaded:${id}`) out.push("ui");
  if (ui.readerFont === `downloaded:${id}`) out.push("reader");
  return out;
}

const unusedCount = computed(
  () => fonts.value.filter((f) => usedBy(f.id).length === 0).length,
);

function applyToReader(id: string) {
  ui.setReaderFont(`downloaded:${id}`);
}

async function remove(id: string) {
  try {
    await api.deleteFont(id);
    if (ui.uiFont === `downloaded:${id}`) ui.setUiFont("default");
    if (ui.readerFont === `downloaded:${id}`) ui.setReaderFont("sans");
    await refresh();
  } catch (e) {
    reportError(e);
  }
}

async function removeUnused() {
  const unused = fonts.value.filter((f) => usedBy(f.id).length === 0);
  if (!unused.length) {
    toast.show(t("settings.fonts.noneUnused"));
    return;
  }
  let removed = 0;
  for (const f of unused) {
    try {
      await api.deleteFont(f.id);
      removed += 1;
    } catch (e) {
      reportError(e);
    }
  }
  await refresh();
  if (removed > 0) toast.show(t("settings.fonts.removedUnused", { count: removed }));
}
</script>

<template>
  <div class="settings-group">
    <h3 class="settings-group-title">{{ t("settings.fonts.storageTitle") }}</h3>
    <p v-if="!fonts.length" class="fs-empty">{{ t("settings.fonts.noneDownloaded") }}</p>
    <template v-else>
      <div class="fs-head">
        <span class="fs-total">{{ fonts.length }} · {{ formatBytes(totalBytes) }}</span>
        <button
          type="button"
          class="s-btn fs-remove-unused"
          :disabled="unusedCount === 0"
          @click="removeUnused"
        >
          {{ t("settings.fonts.removeUnused") }}
          <span v-if="unusedCount > 0" class="fs-unused-badge">{{ unusedCount }}</span>
        </button>
      </div>
      <div class="fs-list">
        <div v-for="f in fonts" :key="f.id" class="fs-item">
          <div class="fs-meta">
            <span class="fs-name">{{ f.label }}</span>
            <span class="fs-sub">
              {{ formatBytes(f.bytes) }}<template v-if="f.license"> · {{ f.license }}</template>
            </span>
          </div>
          <span v-for="u in usedBy(f.id)" :key="u" class="fs-badge">
            {{ u === "ui" ? t("settings.fonts.uiFont") : t("settings.fonts.readerFont") }}
          </span>
          <button
            v-if="!usedBy(f.id).includes('reader')"
            type="button"
            class="fs-apply-btn"
            :title="t('settings.fonts.readerFont')"
            @click="applyToReader(f.id)"
          >
            {{ t("settings.fonts.readerFont") }}
          </button>
          <button
            type="button"
            class="fs-del"
            :title="t('common.delete')"
            :aria-label="t('common.delete')"
            @click="remove(f.id)"
          >
            <Icon name="trash" :size="14" />
          </button>
        </div>
      </div>
    </template>
  </div>
</template>
