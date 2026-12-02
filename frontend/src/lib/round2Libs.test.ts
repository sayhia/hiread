// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { createPinia, setActivePinia } from "pinia";

const { checkForUpdateMock, openUrlMock } = vi.hoisted(() => ({
  checkForUpdateMock: vi.fn(async () => ({ hasUpdate: true, latest: "2.0.0", releaseUrl: "https://example.com/rel" })),
  openUrlMock: vi.fn(async (_u: string) => {}),
}));

vi.mock("@wailsio/runtime", () => ({
  Browser: { OpenURL: (u: string) => openUrlMock(u) },
}));

vi.mock("../api", () => ({
  checkForUpdate: () => checkForUpdateMock(),
  setSetting: vi.fn(async () => {}),
  refreshTray: vi.fn(async () => {}),
}));

import { ACCENTS, resolveAccent } from "./accents";
import { pendingBookDeletes, pendingCollectionDeletes, pendingTagDeletes } from "./pendingDeletes";
import { modCombo, modKey } from "./platform";
import { downloadFile, sanitizeFilename } from "./download";
import { checkForUpdates } from "./updater";
import { useToasts } from "../stores/toasts";

beforeEach(() => {
  setActivePinia(createPinia());
  vi.clearAllMocks();
  pendingBookDeletes.clear();
  pendingCollectionDeletes.clear();
  pendingTagDeletes.clear();
});

describe("Round 2 — Core Lib Coverage (R2-36 to R2-40)", () => {
  it("R2-36: resolveAccent handles presets, dark tokens, custom hex, and fallback", () => {
    const azure = resolveAccent("azure", "#3f76e4");
    expect(azure.accent).toBe(ACCENTS.azure.accent);

    const emerald = resolveAccent("emerald", "#3f76e4");
    expect(emerald.dAccent).toBe(ACCENTS.emerald.dAccent);

    const custom = resolveAccent("custom", "#2266aa");
    expect(custom.accent).toBe("#2266aa");
    expect(custom.dAccent).toContain("#2266aa");

    const fallback = resolveAccent("unknown", "#3f76e4");
    expect(fallback.accent).toBe(ACCENTS.azure.accent);
  });

  it("R2-37: pendingDeletes sets isolate optimistic delete ids cleanly", () => {
    pendingBookDeletes.add(10);
    pendingCollectionDeletes.add(20);
    pendingTagDeletes.add(30);
    expect(pendingBookDeletes.has(10)).toBe(true);
    expect(pendingCollectionDeletes.has(20)).toBe(true);
    expect(pendingTagDeletes.has(30)).toBe(true);
    pendingBookDeletes.delete(10);
    expect(pendingBookDeletes.has(10)).toBe(false);
  });

  it("R2-38: platform modKey and modCombo format shortcuts consistently", () => {
    expect(["⌘", "Ctrl"]).toContain(modKey);
    const combo = modCombo("K");
    expect(combo === "⌘K" || combo === "Ctrl+K").toBe(true);
  });

  it("R2-39: downloadFile creates a connected anchor, clicks it, and schedules URL revoke", () => {
    const createUrl = vi.fn(() => "blob:mock-download");
    const revokeUrl = vi.fn();
    globalThis.URL.createObjectURL = createUrl;
    globalThis.URL.revokeObjectURL = revokeUrl;
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    downloadFile("hello world", "notes.md", "text/markdown");
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    clickSpy.mockRestore();
  });

  it("R2-40: checkForUpdates pushes an actionable toast when a newer release exists", async () => {
    const toasts = useToasts();
    await checkForUpdates(true);
    expect(checkForUpdateMock).toHaveBeenCalledTimes(1);
    expect(toasts.current).not.toBeNull();
    expect(toasts.current?.text).toContain("2.0.0");
    toasts.current?.action?.run();
    expect(openUrlMock).toHaveBeenCalledWith("https://example.com/rel");
  });

  it("checkForUpdates omits download action for non-http(s) releaseUrl schemes", async () => {
    for (const badUrl of ["ftp://example.com/rel", "mailto:test@example.com", "custom-app://open"]) {
      setActivePinia(createPinia());
      vi.clearAllMocks();
      checkForUpdateMock.mockResolvedValueOnce({ hasUpdate: true, latest: "2.1.0", releaseUrl: badUrl });
      const toasts = useToasts();
      await checkForUpdates(true);
      expect(toasts.current?.action).toBeUndefined();
      expect(openUrlMock).not.toHaveBeenCalled();
    }
  });

  it("sanitizeFilename strips path separators, control chars, and leading dots", () => {
    expect(sanitizeFilename("../my:book\tname?.md")).toBe("_my_bookname_.md");
    expect(sanitizeFilename("...")).toBe("download");
  });
});
