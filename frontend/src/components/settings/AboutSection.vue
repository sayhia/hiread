<script setup lang="ts">
// About — the app mark, name, tagline, version, a real update check against
// the repository's release feed, the project links, a copy-diagnostics
// affordance for bug reports, and a colophon. The mark is
// frontend/public/icons/{night,dawn,gold,platinum}.png — the moon-and-book mark shared
// with the macOS dock / window, following the appearance setting.

import { onMounted, onUnmounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { Browser, Events } from "@wailsio/runtime";
import * as api from "../../api";
import { useUi } from "../../stores/ui";
import { reportError, toast } from "../../stores/toasts";
import { copyText } from "../../lib/clipboard";
import { formatFileSize } from "../../lib/bookMeta";
import type { AppInfo, StorageStats, UpdateInfo } from "../../types";
import Icon from "../Icon.vue";
import SettingFlag from "./SettingFlag.vue";

const { t, locale } = useI18n();
const ui = useUi();

// Build identity from the backend (the Go const is the single source of
// truth). A fallback version keeps the pane sensible if the call fails.
const info = ref<AppInfo | null>(null);
const storage = ref<StorageStats | null>(null);
const diagCopied = ref(false);
let diagTimer: ReturnType<typeof setTimeout> | null = null;

onMounted(() => {
  api
    .appInfo()
    .then((v) => (info.value = v))
    .catch(() => {});
  api
    .storageStats()
    .then((s) => (storage.value = s))
    .catch(() => {});
});

onUnmounted(() => {
  if (diagTimer) clearTimeout(diagTimer);
});

// Project links — opened in the system browser (not the webview).
const REPO_URL = "https://github.com/sayhia/hiread";
const links = [
  { label: "GitHub", url: REPO_URL, icon: "globe" as const },
  { labelKey: "settings.about.reportIssue", url: `${REPO_URL}/issues`, icon: "alert" as const },
  { labelKey: "settings.about.releaseNotes", url: `${REPO_URL}/releases`, icon: "list" as const },
];
function openLink(url: string): void {
  const safeUrl = url.trim().replace(/[\u0000-\u001F\u007F\s]+/g, "");
  if (!/^https?:\/\//i.test(safeUrl)) return;
  Browser.OpenURL(safeUrl).catch(() => {});
}

// ── update check — real: the backend asks the release feed. ──
const checking = ref(false);
const update = ref<UpdateInfo | null>(null);
async function onCheck(): Promise<void> {
  if (checking.value) return;
  checking.value = true;
  try {
    update.value = await api.checkForUpdate();
    if (!update.value.hasUpdate) toast.show(t("update.upToDate"));
  } catch (e) {
    reportError(e);
  } finally {
    checking.value = false;
  }
}

// ── in-app update: download + verify through the Wails updater, then restart.
// Progress arrives on the updater's own event (the package renders no window
// in v3.0.0), so this pane owns the whole flow. ──
const installing = ref(false);
const updateReady = ref(false);
const progressPct = ref(0);
let offProgress: (() => void) | null = null;

function onUpdateProgress(ev: { data?: unknown }): void {
  const p = (ev.data ?? {}) as { written?: number; total?: number };
  const total = Number(p.total ?? 0);
  const written = Number(p.written ?? 0);
  progressPct.value = total > 0 ? Math.min(100, Math.round((written / total) * 100)) : 0;
}
onMounted(() => {
  offProgress = Events.On("wails:updater:download-progress", onUpdateProgress);
});
onUnmounted(() => {
  offProgress?.();
  offProgress = null;
});

async function onInstall(): Promise<void> {
  if (installing.value) return;
  installing.value = true;
  updateReady.value = false;
  progressPct.value = 0;
  try {
    await api.downloadAndInstallUpdate();
    updateReady.value = true;
  } catch (e) {
    reportError(e);
  } finally {
    installing.value = false;
  }
}

async function onRestart(): Promise<void> {
  try {
    await api.restartApp();
  } catch (e) {
    reportError(e);
  }
}

// ── copy diagnostics — version + platform, ready to paste into a report. ──
async function copyDiagnostics(): Promise<void> {
  const v = info.value;
  const base = v
    ? `Hiread v${v.version} (${v.os}/${v.arch})`
    : "Hiread (version unavailable)";
  const st = storage.value ? ` · books=${storage.value.bookCount} · chapters=${storage.value.chapterCount}` : "";
  const line = `${base} · lang=${locale.value} · theme=${ui.resolvedTheme} · density=${ui.density} · view=${ui.viewMode} · reduceMotion=${ui.prefs.reduceMotion}${st}`;
  const ok = await copyText(line);
  if (ok) {
    diagCopied.value = true;
    if (diagTimer) clearTimeout(diagTimer);
    diagTimer = setTimeout(() => {
      diagCopied.value = false;
    }, 1800);
    toast.show(t("settings.about.diagCopied"));
  } else {
    toast.error(t("common.copyFailed"));
  }
}
</script>

<template>
  <div class="s-about">
    <div class="about-hero">
      <img
        class="about-mark"
        :src="ui.iconSrc"
        :data-tone="ui.appIcon"
        alt="Hiread"
        width="76"
        height="76"
      />
      <h1 class="app-name">Hiread</h1>
      <p class="tagline">{{ t("settings.about.tagline") }}</p>
      <button
        type="button"
        class="version-chip"
        :class="{ copied: diagCopied }"
        :title="t('settings.about.copyDiag')"
        @click="copyDiagnostics"
      >
        <span>v{{ info?.version ?? "…" }}</span>
        <span v-if="info" class="version-platform">{{ info.os }}/{{ info.arch }}</span>
        <Icon :name="diagCopied ? 'check' : 'copy'" :size="11" />
      </button>
    </div>

    <!-- A found update surfaces inline, not just as a transient toast. -->
    <div v-if="update?.hasUpdate" class="about-update">
      <Icon name="sparkle" :size="14" />
      <span>{{ t("update.available", { version: update.latest }) }}</span>
      <button type="button" class="s-btn primary" :disabled="installing" @click="onInstall">
        {{ installing ? t("update.installing", { percent: progressPct }) : t("update.install") }}
      </button>
      <button
        type="button"
        v-if="update.releaseUrl"
        class="s-btn ghost"
        @click="openLink(update.releaseUrl)"
      >
        {{ t("update.download") }}
      </button>
    </div>

    <!-- Downloaded + verified: the helper swaps the binary on restart. -->
    <div v-if="updateReady" class="about-update">
      <Icon name="check" :size="14" />
      <span>{{ t("update.ready") }}</span>
      <button type="button" class="s-btn primary" @click="onRestart">
        {{ t("update.restart") }}
      </button>
    </div>

    <div class="about-actions">
      <button type="button" class="about-btn" @click="onCheck" :disabled="checking">
        <Icon name="refresh" :size="14" :class="checking ? 'spinning' : ''" />
        {{ checking ? t("update.checking") : t("update.checkButton") }}
      </button>
      <button
        type="button"
        class="about-btn ghost about-diag-btn"
        :class="{ copied: diagCopied }"
        @click="copyDiagnostics"
      >
        <Icon :name="diagCopied ? 'check' : 'copy'" :size="14" />
        {{ diagCopied ? t("settings.about.diagCopied") : t("settings.about.copyDiag") }}
      </button>
      <button
        v-for="l in links"
        :key="l.url"
        type="button"
        class="about-btn ghost"
        @click="openLink(l.url)"
      >
        <Icon :name="l.icon" :size="14" />
        {{ "label" in l && l.label ? l.label : t(l.labelKey!) }}
      </button>
    </div>

    <div v-if="storage" class="about-telemetry">
      <span>{{ t("settings.advanced.dbUsageDesc", { books: storage.bookCount, chapters: storage.chapterCount }) }}</span>
      <span>·</span>
      <span>{{ formatFileSize(storage.dbBytes) }}</span>
    </div>

    <!-- Background update flow: checking and downloading happen on their own;
         applying still needs an explicit Restart so a session is never cut. -->
    <div class="about-auto-update">
      <SettingFlag
        setting-key="update_auto_check"
        :label="t('settings.about.autoCheck')"
        :desc="t('settings.about.autoCheckDesc')"
        :fallback="true"
      />
      <SettingFlag
        setting-key="update_auto_download"
        :label="t('settings.about.autoDownload')"
        :desc="t('settings.about.autoDownloadDesc')"
        :fallback="true"
      />
    </div>

    <div class="about-colophon">
      <div class="about-colophon-label">{{ t("settings.about.colophon") }}</div>
      <p>{{ t("settings.about.creditsBuilt") }}</p>
      <p class="about-thanks">{{ t("settings.about.creditsThanks") }}</p>
    </div>
  </div>
</template>
