<script setup lang="ts">
// Storage: what the library costs on disk, and the one maintenance action a
// SQLite-backed library needs. There is deliberately no retention policy here —
// every book in a library was put there on purpose, so nothing should expire on
// its own.

import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useQuery, useQueryClient } from "@tanstack/vue-query";
import * as api from "../../api";
import { reportError, toast } from "../../stores/toasts";
import { formatBytes } from "./helpers";
import Icon from "../Icon.vue";
import SettingsRow from "./SettingsRow.vue";

const { t } = useI18n();
const qc = useQueryClient();
const busy = ref(false);

const stats = useQuery({
  queryKey: ["storage-stats"],
  queryFn: api.storageStats,
  staleTime: 30_000,
});

function refreshStats(): void {
  qc.invalidateQueries({ queryKey: ["storage-stats"] });
}

/** VACUUM rebuilds the database file. Deleting a 40 MB illustrated book frees
 *  its pages for reuse but does not shrink the file — which is exactly when a
 *  user comes looking for this button. */
async function vacuum(): Promise<void> {
  busy.value = true;
  try {
    await api.vacuumDb();
    await qc.invalidateQueries({ queryKey: ["storage-stats"] });
    toast.show(t("settings.advanced.vacuumDone"));
  } catch (e) {
    reportError(e);
  } finally {
    busy.value = false;
  }
}

const s = computed(() => stats.data.value);
const usageDesc = computed(() =>
  s.value
    ? t("settings.advanced.dbUsageDesc", {
        books: s.value.bookCount,
        chapters: s.value.chapterCount,
      })
    : t("settings.advanced.calculating"),
);
/** How much of the database is book payload — images and PDF originals — rather
 *  than text and metadata. It is almost always the bulk of it. */
const payload = computed(() => (s.value ? formatBytes(s.value.resourceBytes) : "—"));
const payloadPct = computed(() => {
  if (!s.value || s.value.dbBytes <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((s.value.resourceBytes / s.value.dbBytes) * 100)));
});
const avgBookSize = computed(() => {
  if (!s.value || s.value.bookCount <= 0 || s.value.dbBytes <= 0) return "";
  return formatBytes(Math.round(s.value.dbBytes / s.value.bookCount));
});
</script>

<template>
  <div class="settings-group">
    <div class="s-storage-head">
      <h3 class="settings-group-title">{{ t("settings.advanced.storage") }}</h3>
      <span v-if="avgBookSize" class="s-storage-avg">~{{ avgBookSize }} / #</span>
      <button
        type="button"
        class="s-storage-refresh"
        :disabled="stats.isFetching.value"
        :title="t('common.retry')"
        :aria-label="t('common.retry')"
        @click="refreshStats"
      >
        <Icon name="refresh" :size="12" :class="{ spinning: stats.isFetching.value }" />
      </button>
    </div>
    <div v-if="s && s.dbBytes > 0" class="s-storage-meter">
      <div class="s-storage-bar" aria-hidden="true">
        <div class="s-storage-bar-payload" :style="{ width: `${payloadPct}%` }" />
      </div>
      <div class="s-storage-legend">
        <span>
          <i class="s-storage-dot payload" /> {{ t("settings.advanced.bookPayload") }} ({{ payloadPct }}%)
        </span>
        <span>
          <i class="s-storage-dot meta" /> {{ t("settings.advanced.dbIndex") }} ({{ 100 - payloadPct }}%)
        </span>
      </div>
    </div>
    <SettingsRow :label="t('settings.advanced.dbUsage')" :desc="usageDesc">
      <span class="s-value">{{ s ? formatBytes(s.dbBytes) : "—" }}</span>
    </SettingsRow>
    <SettingsRow
      :label="t('settings.advanced.bookPayload')"
      :desc="t('settings.advanced.bookPayloadDesc')"
    >
      <span class="s-value">{{ payload }}</span>
    </SettingsRow>
    <SettingsRow :label="t('settings.advanced.vacuum')" :desc="t('settings.advanced.vacuumDesc')">
      <button type="button" class="s-btn" @click="vacuum" :disabled="busy">
        {{ t("settings.advanced.compress") }}
      </button>
    </SettingsRow>
  </div>
</template>
