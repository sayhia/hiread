<script setup lang="ts">
// Header update affordance. Silent while there is nothing to say; a badge
// appears when a release is available, a percent while downloading, and a
// Restart action once it is staged. The dialog stays out of the way — the
// About pane keeps the detailed toggles.

import { onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { Browser } from "@wailsio/runtime";
import { useUpdate } from "../stores/update";
import Icon from "./Icon.vue";

const { t } = useI18n();
const { phase, latest, releaseUrl, percent, check, install, restart } = useUpdate();

const open = ref(false);
const root = ref<HTMLElement | null>(null);

function onOutside(e: MouseEvent): void {
  if (root.value && !root.value.contains(e.target as Node)) open.value = false;
}
onMounted(() => document.addEventListener("pointerdown", onOutside));
onBeforeUnmount(() => document.removeEventListener("pointerdown", onOutside));

function act(): void {
  if (phase.value === "available" || phase.value === "ready") {
    open.value = !open.value;
    return;
  }
  if (phase.value === "downloading" || phase.value === "checking") {
    open.value = !open.value;
    return;
  }
  // idle / uptodate / error: a manual check, then show its result.
  open.value = true;
  void check();
}

function openRelease(): void {
  const url = releaseUrl.value;
  if (/^https?:\/\//i.test(url)) Browser.OpenURL(url).catch(() => {});
}
</script>

<template>
  <div class="upd-ind" ref="root">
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
        :class="{ spinning: phase === 'checking' || phase === 'downloading' }"
      />
      <span v-if="phase === 'downloading'" class="upd-pct">{{ percent }}</span>
      <span v-else-if="phase === 'available'" class="upd-dot" aria-hidden="true" />
      <span v-else-if="phase === 'ready'" class="upd-dot is-ready" aria-hidden="true" />
    </button>

    <div v-if="open" class="upd-pop" role="dialog" :aria-label="t('update.indicator')">
      <template v-if="phase === 'checking'">
        <p class="upd-line">{{ t("update.checking") }}</p>
      </template>
      <template v-else-if="phase === 'uptodate'">
        <p class="upd-line">{{ t("update.upToDate") }}</p>
      </template>
      <template v-else-if="phase === 'error'">
        <p class="upd-line">{{ t("update.checkFailed") }}</p>
        <div class="upd-actions">
          <button type="button" class="s-btn" @click="check()">{{ t("common.retry") }}</button>
        </div>
      </template>
      <template v-else-if="phase === 'available'">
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
          <button type="button" class="s-btn primary" @click="restart()">{{ t("update.restart") }}</button>
        </div>
      </template>
    </div>
  </div>
</template>
