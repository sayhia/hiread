// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import i18n from "../i18n";
import { useUi } from "../stores/ui";

vi.mock("../api", () => ({
  libraryCounts: vi.fn(async () => ({ all: 10, reading: 3, favorite: 2, finished: 4 })),
  listCollections: vi.fn(async () => [
    { id: 1, name: "Fiction", bookCount: 4 },
    { id: 2, name: "History", bookCount: 2 },
  ]),
  listTags: vi.fn(async () => [
    { id: 10, name: "Classic", color: "amber", bookCount: 3 },
  ]),
  setSetting: vi.fn(async () => {}),
  refreshTray: vi.fn(async () => {}),
  toggleFullscreen: vi.fn(async () => true),
}));

import TextReaderToolbar from "./reader/text/TextReaderToolbar.vue";
import Sidebar from "./Sidebar.vue";
import HighlightsBentoStrip from "./highlights/HighlightsBentoStrip.vue";

function makePlugins() {
  const pinia = createPinia();
  setActivePinia(pinia);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { pinia, plugins: [pinia, [VueQueryPlugin, { queryClient: qc }], i18n] as any[] };
}

beforeEach(() => {
  localStorage.clear();
});

describe("Hundred-Round V17 Optimization Suite", () => {
  it("Track A: TextReaderToolbar provides a quick Focus Mode toggle synced with ui.focusMode", async () => {
    const { plugins } = makePlugins();
    const ui = useUi();
    expect(ui.focusMode).toBe(false);

    const noop = () => {};
    const wrapper = mount(TextReaderToolbar, {
      props: {
        bookId: 1,
        bookTitle: "Dune",
        chapterTitle: "Chapter 1",
        bookPercent: 0.25,
        scrolled: false,
        chromeVisible: true,
        tocOpen: false,
        typeOpen: false,
        summaryOpen: false,
        moreOpen: false,
        transOpen: false,
        transView: "original",
        targetLang: "zh",
        engine: "google",
        translating: false,
        hasTranslation: false,
        jobDone: 0,
        jobTotal: 0,
        isFavorite: false,
        isFinished: false,
        speechSupported: false,
        speechSpeaking: false,
        speechPaused: false,
        autoScrolling: false,
        onToggleToc: noop,
        onToggleType: noop,
        onToggleSummary: noop,
        onToggleMore: noop,
        onCloseMore: noop,
        onAddBookmark: noop,
        onToggleTranslation: noop,
        onToggleTransOpen: noop,
        onPickView: noop,
        onPickLang: noop,
        onPickEngine: noop,
        onCloseTrans: noop,
        onFavorite: noop,
        onFinish: noop,
        onToggleSpeech: noop,
        onStopSpeech: noop,
        onToggleAuto: noop,
        onCloseType: noop,
        onOpenSettings: noop,
      },
      global: { plugins },
    });

    const focusBtn = wrapper.find(".tb-focus-btn");
    expect(focusBtn.exists()).toBe(true);
    expect(focusBtn.attributes("aria-pressed")).toBe("false");

    await focusBtn.trigger("click");
    await flushPromises();
    expect(ui.focusMode).toBe(true);
    expect(focusBtn.classes()).toContain("on");
    expect(focusBtn.attributes("aria-pressed")).toBe("true");
  });

  it("Track B: Sidebar supports persisted collapsible Shelves & Tags sections without top-nav badges", async () => {
    const { plugins } = makePlugins();
    const wrapper = mount(Sidebar, { global: { plugins } });
    await flushPromises();

    // Verify Shelves & Tags are initially expanded
    expect(wrapper.text()).toContain("Fiction");
    expect(wrapper.text()).toContain("Classic");

    const shelvesToggle = wrapper.find('.sb-section-toggle[data-section="shelves"]');
    expect(shelvesToggle.exists()).toBe(true);
    expect(shelvesToggle.attributes("aria-expanded")).toBe("true");

    await shelvesToggle.trigger("click");
    expect(shelvesToggle.attributes("aria-expanded")).toBe("false");
    expect(wrapper.text()).not.toContain("Fiction");
    expect(localStorage.getItem("sidebar.shelvesCollapsed")).toBe("1");

    const tagsToggle = wrapper.find('.sb-section-toggle[data-section="tags"]');
    expect(tagsToggle.exists()).toBe(true);
    await tagsToggle.trigger("click");
    expect(tagsToggle.attributes("aria-expanded")).toBe("false");
    expect(wrapper.text()).not.toContain("Classic");
    expect(localStorage.getItem("sidebar.tagsCollapsed")).toBe("1");
  });

  it("Track C: HighlightsBentoStrip displays annotated percentage and avg notes per book telemetry", () => {
    const { plugins } = makePlugins();
    const rows: any[] = [
      { id: 1, bookId: 10, bookTitle: "Sapiens", text: "A", note: "Note 1", color: "yellow", createdAt: 1 },
      { id: 2, bookId: 10, bookTitle: "Sapiens", text: "B", note: "", color: "yellow", createdAt: 2 },
      { id: 3, bookId: 20, bookTitle: "Dune", text: "C", note: "Note 2", color: "blue", createdAt: 3 },
      { id: 4, bookId: 20, bookTitle: "Dune", text: "D", note: "", color: "blue", createdAt: 4 },
    ];

    const wrapper = mount(HighlightsBentoStrip, {
      props: {
        rows,
        colorCounts: { yellow: 2, blue: 2 },
        colorFilter: null,
        annotatedOnly: false,
      },
      global: { plugins },
    });

    expect(wrapper.find(".hl-bento-pct").text()).toBe("50%");
    expect(wrapper.find(".hl-bento-avg").exists()).toBe(true);
    expect(wrapper.find(".hl-bento-avg").text()).toContain("2");
  });
});
