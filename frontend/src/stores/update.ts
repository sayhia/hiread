// Global in-app update state. The header indicator and the About pane both
// read it, so a check or download started in one place is visible in the
// other. The backend auto-check loop drives most transitions through events;
// the indicator only nudges a check when nothing has happened yet.

import { ref } from "vue";
import { Events } from "@wailsio/runtime";
import * as api from "../api";
import { reportError } from "./toasts";

export type UpdatePhase =
  | "idle"
  | "checking"
  | "uptodate"
  | "available"
  | "downloading"
  | "ready"
  | "error";

const phase = ref<UpdatePhase>("idle");
const latest = ref("");
const releaseUrl = ref("");
const percent = ref(0);
let wired = false;

function on<T>(name: string, fn: (data: T | undefined) => void): void {
  Events.On(name, (e: { data?: unknown }) => fn(e?.data as T | undefined));
}

/** Subscribe once per process, not per component instance. */
function wire(): void {
  if (wired) return;
  wired = true;
  on("wails:updater:check-started", () => {
    phase.value = "checking";
  });
  on<{ version?: string }>("wails:updater:update-available", (d) => {
    latest.value = d?.version ?? latest.value;
    phase.value = "available";
  });
  on("wails:updater:no-update", () => {
    phase.value = "uptodate";
  });
  on<{ written?: number; total?: number }>("wails:updater:download-progress", (d) => {
    const total = Number(d?.total ?? 0);
    const written = Number(d?.written ?? 0);
    percent.value = total > 0 ? Math.min(100, Math.round((written / total) * 100)) : 0;
    phase.value = "downloading";
  });
  on("wails:updater:update-ready", () => {
    phase.value = "ready";
    percent.value = 100;
  });
  on("wails:updater:error", () => {
    phase.value = "error";
  });
}

export function useUpdate() {
  wire();

  async function check(silent = false): Promise<void> {
    if (phase.value === "checking" || phase.value === "downloading") return;
    phase.value = "checking";
    try {
      const info = await api.checkForUpdate();
      releaseUrl.value = info.releaseUrl;
      if (info.hasUpdate) {
        latest.value = info.latest;
        phase.value = "available";
      } else {
        phase.value = "uptodate";
      }
    } catch (e) {
      phase.value = "error";
      if (!silent) reportError(e);
    }
  }

  async function install(): Promise<void> {
    if (phase.value === "downloading" || phase.value === "checking") return;
    phase.value = "downloading";
    percent.value = 0;
    try {
      await api.downloadAndInstallUpdate();
      phase.value = "ready";
      percent.value = 100;
    } catch (e) {
      phase.value = "error";
      reportError(e);
    }
  }

  async function restart(): Promise<void> {
    try {
      await api.restartApp();
    } catch (e) {
      reportError(e);
    }
  }

  return { phase, latest, releaseUrl, percent, check, install, restart };
}
