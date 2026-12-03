// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import i18n from "../i18n";

const eventHandlers = new Map<string, (e: { data?: unknown }) => void>();
const checkForUpdateMock = vi.fn(async () => ({ hasUpdate: false, latest: "1.9.0", releaseUrl: "" }));
const downloadAndInstallUpdateMock = vi.fn(async () => {});
const restartAppMock = vi.fn(async () => {});

vi.mock("@wailsio/runtime", () => ({
  Browser: { OpenURL: vi.fn(async () => {}) },
  Events: {
    On: (name: string, cb: (e: { data?: unknown }) => void) => {
      eventHandlers.set(name, cb);
      return () => eventHandlers.delete(name);
    },
  },
}));

vi.mock("../api", () => ({
  aiConfigured: vi.fn(async () => true),
  appInfo: vi.fn(async () => ({ version: "1.9.0", os: "darwin", arch: "arm64" })),
  storageStats: vi.fn(async () => ({ bookCount: 12, chapterCount: 180, dbBytes: 1048576 })),
  checkForUpdate: () => checkForUpdateMock(),
  downloadAndInstallUpdate: () => downloadAndInstallUpdateMock(),
  restartApp: () => restartAppMock(),
  coverBytes: vi.fn(async () => new Uint8Array()),
  setBookFlag: vi.fn(async () => {}),
  setSetting: vi.fn(async () => {}),
  getSetting: vi.fn(async () => null),
  refreshTray: vi.fn(async () => {}),
}));

import TranslatePopover from "./reader/shared/TranslatePopover.vue";
import ShelfShowcase from "./ShelfShowcase.vue";
import AboutSection from "./settings/AboutSection.vue";
import UpdateIndicator from "./UpdateIndicator.vue";
import { useUpdate } from "../stores/update";

function makePlugins() {
  const pinia = createPinia();
  setActivePinia(pinia);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { pinia, plugins: [pinia, [VueQueryPlugin, { queryClient: qc }], i18n] as any[] };
}

beforeEach(() => {
  localStorage.clear();
});

describe("Hundred-Round V18 Optimization Suite", () => {
  it("Track A: TranslatePopover renders quick language chips and live percentage progress", async () => {
    const { plugins } = makePlugins();
    const onLang = vi.fn();
    const wrapper = mount(TranslatePopover, {
      props: {
        view: "bilingual",
        lang: "zh",
        engine: "google",
        busy: true,
        done: 3,
        total: 4,
        translated: false,
        onView: vi.fn(),
        onLang,
        onEngine: vi.fn(),
        onClose: vi.fn(),
      },
      global: { plugins },
    });

    expect(wrapper.find(".tr-pop-pct").text()).toBe("75%");
    const chips = wrapper.findAll(".tr-pop-lang-chip");
    expect(chips.length).toBeGreaterThanOrEqual(2);
    // Chips are disabled while busy
    expect(chips[0].attributes("disabled")).toBeDefined();

    await wrapper.setProps({ busy: false });
    await chips[1].trigger("click");
    expect(onLang).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });

  it("Track B: ShelfShowcase renders interactive fan dots and switches spotlight on click or wheel", async () => {
    const { plugins } = makePlugins();
    const makeBook = (id: number, title: string): any => ({
      id,
      title,
      author: "Author",
      format: "epub",
      hasCover: false,
      percent: 0.3,
      charCount: 10000,
      chapterCount: 5,
      isFavorite: false,
      isFinished: false,
      tags: [],
    });
    const books = [makeBook(1, "Dune"), makeBook(2, "Foundation"), makeBook(3, "Neuromancer")];

    const wrapper = mount(ShelfShowcase, {
      props: { heroBook: books[0], fanBooks: books },
      global: { plugins },
    });

    const dots = wrapper.findAll(".showcase-fan-dot");
    expect(dots).toHaveLength(3);
    expect(dots[0].classes()).toContain("active");

    await dots[2].trigger("click");
    expect(wrapper.find(".library-hero-title").text()).toBe("Neuromancer");
    expect(wrapper.findAll(".showcase-fan-dot")[2].classes()).toContain("active");
  });

  it("Track C: AboutSection copies diagnostics with inline copied feedback state", async () => {
    const { plugins } = makePlugins();
    const writeText = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const wrapper = mount(AboutSection, { global: { plugins } });
    await flushPromises();

    const diagBtn = wrapper.find(".about-diag-btn");
    expect(diagBtn.exists()).toBe(true);
    await diagBtn.trigger("click");
    await flushPromises();

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0][0]).toContain("Hiread v1.9.0 (darwin/arm64)");
    expect(writeText.mock.calls[0][0]).toContain("books=12");
    expect(diagBtn.classes()).toContain("copied");
  });

  it("useUpdate guards concurrent check/install and syncs wails:updater:* events", async () => {
    makePlugins();
    const store = useUpdate();
    store.phase.value = "idle";
    store.latest.value = "";
    store.releaseUrl.value = "";
    store.percent.value = 0;
    checkForUpdateMock.mockClear();
    downloadAndInstallUpdateMock.mockClear();
    restartAppMock.mockClear();

    let resolveCheck!: (v: { hasUpdate: boolean; latest: string; releaseUrl: string }) => void;
    checkForUpdateMock.mockImplementationOnce(
      () => new Promise((r) => { resolveCheck = r; }),
    );
    const p1 = store.check(true);
    expect(store.phase.value).toBe("checking");
    const p2 = store.check(true);
    await store.install();
    expect(checkForUpdateMock).toHaveBeenCalledTimes(1);
    expect(downloadAndInstallUpdateMock).not.toHaveBeenCalled();

    resolveCheck({ hasUpdate: true, latest: "0.2.0", releaseUrl: "https://example.com/r" });
    await Promise.all([p1, p2]);
    expect(store.phase.value).toBe("available");
    expect(store.latest.value).toBe("0.2.0");

    downloadAndInstallUpdateMock.mockImplementationOnce(async () => {
      eventHandlers.get("wails:updater:download-progress")?.({ data: { written: 30, total: 100 } });
      expect(store.phase.value).toBe("downloading");
      expect(store.percent.value).toBe(30);
    });
    await store.install();
    expect(store.phase.value).toBe("ready");
    expect(store.percent.value).toBe(100);

    await store.restart();
    expect(restartAppMock).toHaveBeenCalledTimes(1);

    eventHandlers.get("wails:updater:no-update")?.({});
    expect(store.phase.value).toBe("uptodate");
  });

  it("AboutSection shares global update state with useUpdate()", async () => {
    const { plugins } = makePlugins();
    const store = useUpdate();
    store.phase.value = "idle";
    store.latest.value = "";
    store.releaseUrl.value = "";
    store.percent.value = 0;

    const wrapper = mount(AboutSection, { global: { plugins } });
    await flushPromises();
    expect(wrapper.find(".about-update").exists()).toBe(false);

    eventHandlers.get("wails:updater:update-available")?.({ data: { version: "0.9.0" } });
    await flushPromises();
    expect(wrapper.find(".about-update").exists()).toBe(true);
    expect(wrapper.find(".about-update").text()).toContain("0.9.0");

    eventHandlers.get("wails:updater:update-ready")?.({});
    await flushPromises();
    expect(wrapper.find(".about-update .s-btn.primary").text()).toBe(i18n.global.t("update.restart"));
    wrapper.unmount();
  });

  it("UpdateIndicator stays hidden until actionable and closes popover on Escape or restart", async () => {
    const { plugins } = makePlugins();
    const store = useUpdate();
    store.phase.value = "idle";
    store.latest.value = "";
    store.releaseUrl.value = "";
    store.percent.value = 0;

    const wrapper = mount(UpdateIndicator, { global: { plugins } });
    expect(wrapper.find(".upd-ind").exists()).toBe(false);

    store.phase.value = "available";
    store.latest.value = "0.5.0";
    await flushPromises();
    expect(wrapper.find(".upd-ind").exists()).toBe(true);

    await wrapper.find(".upd-btn").trigger("click");
    expect(wrapper.find(".upd-pop").exists()).toBe(true);

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flushPromises();
    expect(wrapper.find(".upd-pop").exists()).toBe(false);

    store.phase.value = "ready";
    await flushPromises();
    await wrapper.find(".upd-btn").trigger("click");
    expect(wrapper.find(".upd-pop").exists()).toBe(true);
    await wrapper.find(".upd-pop .s-btn.primary").trigger("click");
    expect(restartAppMock).toHaveBeenCalled();
    expect(wrapper.find(".upd-pop").exists()).toBe(false);
    wrapper.unmount();
  });
});
