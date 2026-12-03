<script setup lang="ts">
// Header update affordance. Silent while there is nothing to say; a badge
// appears when a release is available, a percent while downloading, and a
// Restart action once it is staged. The dialog stays out of the way — the
// About pane keeps the detailed toggles.

import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { Browser } from "@wailsio/runtime";
import { useEscapeKey } from "../composables/useEscapeKey";
import { useUpdate } from "../stores/update";
import Icon from "./Icon.vue";

const { t } = useI18n();
const { phase, latest, releaseUrl, percent, install, restart } = useUpdate();

// Nothing to show until there is something to show: the icon only exists when
// a release is available, downloading, or staged for restart. Manual checks
// live in the About pane.
const visible = computed(
  () => phase.value === "available" || phase.value === "downloading" || phase.value === "ready",
);

const open = ref(false);
const root = ref<HTMLElement | null>(null);

useEscapeKey(() => {
  open.value = false;
}, open);

watch(visible, (v) => {
  if (!v) open.value = false;
});

function onOutside(e: MouseEvent): void {
  if (root.value && !root.value.contains(e.target as Node)) open.value = false;
}
onMounted(() => document.addEventListener("pointerdown", onOutside));
onBeforeUnmount(() => document.removeEventListener("pointerdown", onOutside));

function act(): void {
  open.value = !open.value;
}

function openRelease(): void {
  const safeUrl = releaseUrl.value.trim().replace(/[\u0000-\u001F\u007F\s]+/g, "");
  if (/^https?:\/\//i.test(safeUrl)) Browser.OpenURL(safeUrl).catch(() => {});
  open.value = false;
}

function onRestart(): void {
  open.value = false;
  void restart();
}
</script>

<template>
  <div v-if="visible" class="upd-ind" ref="root">
    <button
      type="button"
      class="studio-icon-btn upd-btn"
      :class="`is-${phase}`"
      :aria-label="t('update.indicator')"
      :title="phase === 'available' ? t('update.available', { version: latest }) : t('update.indicator')"
      :aria-expanded="open"
      @click="act"
    >
      <Icon
        name="refresh"
        :size="16"
        :class="{ spinning: phase === 'downloading' }"
      />
      <span v-if="phase === 'downloading'" class="upd-pct">{{ percent }}</span>
      <span v-else-if="phase === 'available'" class="upd-dot" aria-hidden="true" />
      <span v-else-if="phase === 'ready'" class="upd-dot is-ready" aria-hidden="true" />
    </button>

    <div v-if="open" class="upd-pop" role="dialog" :aria-label="t('update.indicator')">
      <template v-if="phase === 'available'">
        <p class="upd-line strong">{{ t("update.available", { version: latest }) }}</p>
        <div class="upd-actions">
          <button type="button" class="s-btn primary" @click="install()">{{ t("update.install") }}</button>
          <button v-if="releaseUrl" type="button" class="s-btn" @click="openRelease">
            {{ t("update.download") }}
          </button>
        </div>
      </template>
      <template v-else-if="phase === 'downloading'">
        <p class="upd-line">{{ t("update.installing", { percent }) }}</p>
        <div class="upd-bar"><span :style="{ width: `${percent}%` }" /></div>
      </template>
      <template v-else-if="phase === 'ready'">
        <p class="upd-line strong">{{ t("update.readyShort") }}</p>
        <div class="upd-actions">
          <button type="button" class="s-btn primary" @click="onRestart">{{ t("update.restart") }}</button>
        </div>
      </template>
    </div>
  </div>
</template>
