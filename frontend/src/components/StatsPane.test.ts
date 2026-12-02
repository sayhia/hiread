// Regression tests for Reading Stats ("阅读统计") navigation and StatsPane dashboard.
//
// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createI18n } from "vue-i18n";
import en from "../locales/en.json";
import type { Book, Collection, HighlightWithContext, Tag } from "../types";

const TODAY = new Date().toISOString();

const BOOKS: Book[] = [
  {
    id: 1,
    title: "Thinking in Systems",
    author: "Donella H. Meadows",
    language: "en",
    publisher: "Chelsea Green",
    format: "epub",
    fileName: "systems.epub",
    fileSize: 1_200_000,
    collectionId: 10,
    hasCover: false,
    chapterCount: 7,
    charCount: 40_000,
    pageCount: 0,
    addedAt: TODAY,
    lastReadAt: TODAY,
    isFinished: false,
    isFavorite: true,
    percent: 0.5,
    tags: [{ id: 1, name: "systems", color: "blue", position: 0, bookCount: 1 }],
  },
  {
    id: 2,
    title: "The Timeless Way of Building",
    author: "Christopher Alexander",
    language: "en",
    publisher: "Oxford",
    format: "pdf",
    fileName: "timeless.pdf",
    fileSize: 4_500_000,
    collectionId: null,
    hasCover: false,
    chapterCount: 25,
    charCount: 80_000,
    pageCount: 552,
    addedAt: TODAY,
    lastReadAt: TODAY,
    isFinished: true,
    isFavorite: false,
    percent: 1,
    tags: [],
  },
];

const HIGHLIGHTS: HighlightWithContext[] = [
  {
    id: 11,
    bookId: 1,
    chapterIndex: 0,
    quote: "A system is more than the sum of its parts.",
    prefix: "",
    suffix: "",
    textOffset: 0,
    color: "yellow",
    note: "Foundational definition",
    createdAt: TODAY,
    bookTitle: "Thinking in Systems",
    bookAuthor: "Donella H. Meadows",
    chapterTitle: "The Basics",
  },
  {
    id: 12,
    bookId: 1,
    chapterIndex: 1,
    quote: "Feedback loops govern stability and change.",
    prefix: "",
    suffix: "",
    textOffset: 0,
    color: "blue",
    note: "",
    createdAt: TODAY,
    bookTitle: "Thinking in Systems",
    bookAuthor: "Donella H. Meadows",
    chapterTitle: "Loops",
  },
];

const COLLECTIONS: Collection[] = [
  { id: 10, name: "Architecture & Systems", position: 0, bookCount: 1 },
];

const TAGS: Tag[] = [
  { id: 1, name: "systems", color: "blue", position: 0, bookCount: 1 },
];

vi.mock("../api", () => ({
  listBooks: vi.fn(async () => BOOKS),
  listAllHighlights: vi.fn(async () => HIGHLIGHTS),
  libraryCounts: vi.fn(async () => ({
    all: 2,
    reading: 1,
    favorite: 1,
    finished: 1,
    highlights: 2,
  })),
  listCollections: vi.fn(async () => COLLECTIONS),
  listTags: vi.fn(async () => TAGS),
  storageStats: vi.fn(async () => ({
    dbBytes: 2_048_000,
    bookCount: 2,
    chapterCount: 32,
  })),
  setSetting: vi.fn(async () => {}),
  getSetting: vi.fn(async () => null),
  toggleFullscreen: vi.fn(async () => false),
}));

vi.mock("@wailsio/runtime", () => ({
  Events: { On: () => () => {} },
  Browser: { OpenURL: vi.fn() },
}));

const i18n = createI18n({ legacy: false, locale: "en", messages: { en } });

function makePlugins() {
  const pinia = createPinia();
  setActivePinia(pinia);
  const vueQuery: [typeof VueQueryPlugin, Record<string, unknown>] = [
    VueQueryPlugin,
    { queryClient: new QueryClient() },
  ];
  return [pinia, vueQuery, i18n];
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe("Reading Stats (阅读统计)", () => {
  it("renders Reading Stats pill right after Reading Notes in StudioHeader and switches pane", async () => {
    const StudioHeader = (await import("./StudioHeader.vue")).default;
    const { useUi } = await import("../stores/ui");
    const wrapper = mount(StudioHeader, {
      props: {
        dockCollapsed: false,
        counts: { all: 2, reading: 1, favorite: 1, finished: 1, highlights: 2 },
      },
      global: { plugins: makePlugins() },
    });
    await flushPromises();

    const pills = wrapper.findAll(".studio-nav-pill");
    expect(pills).toHaveLength(3);
    expect(pills[0].text()).toContain("Library");
    expect(pills[1].text()).toContain("Reading Notes");
    expect(pills[2].text()).toContain("Reading Stats");

    const ui = useUi();
    expect(ui.middlePane).toBe("library");
    await pills[2].trigger("click");
    expect(ui.middlePane).toBe("stats");
    expect(pills[2].classes()).toContain("active");
    wrapper.unmount();
  });

  it("renders Bento KPIs, 84-day heatmap, format breakdown, and interactive actions in StatsPane", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

    const StatsPane = (await import("./StatsPane.vue")).default;
    const { useUi } = await import("../stores/ui");
    const wrapper = mount(StatsPane, {
      global: { plugins: makePlugins() },
    });
    await flushPromises();

    // 4 Bento KPI cards
    const kpis = wrapper.findAll(".stats-kpi-card");
    expect(kpis).toHaveLength(4);
    expect(kpis[0].text()).toContain("2");
    expect(kpis[0].text()).toContain("50%");
    expect(kpis[3].text()).toContain("2");

    // 84-day (12-week) activity heatmap
    expect(wrapper.findAll(".stats-heatmap-grid .stats-heat-cell")).toHaveLength(84);

    // Format breakdown bars (EPUB + PDF)
    const fmtRows = wrapper.findAll(".stats-rank-row.static");
    expect(fmtRows).toHaveLength(2);

    // Clicking an in-progress book opens it
    const activeBookBtn = wrapper.find("button.stats-rank-row");
    expect(activeBookBtn.exists()).toBe(true);
    await activeBookBtn.trigger("click");
    const ui = useUi();
    expect(ui.selectedBookId).toBe(1);

    // Copy Report copies Markdown to clipboard
    const headerBtns = wrapper.findAll(".list-meta .list-meta-btn");
    expect(headerBtns).toHaveLength(2);
    await headerBtns[0].trigger("click");
    await flushPromises();
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("# Reading Stats"));

    // AI Review triggers ui.requestAi
    await headerBtns[1].trigger("click");
    expect(ui.aiRequest?.mode).toBe("ask");
    expect(ui.aiRequest?.prompt).toContain("Thinking in Systems");
    wrapper.unmount();
  });

  it("renders Monthly Reading Trend chart (6M/12M toggle) and editable Annual Goal ring", async () => {
    const StatsPane = (await import("./StatsPane.vue")).default;
    const wrapper = mount(StatsPane, {
      global: { plugins: makePlugins() },
    });
    await flushPromises();

    // Monthly trend defaults to 6 months, switches to 12 months
    expect(wrapper.findAll(".stats-trend-point-group")).toHaveLength(6);
    const segBtns = wrapper.findAll(".stats-seg-btn");
    expect(segBtns).toHaveLength(2);
    await segBtns[1].trigger("click");
    expect(wrapper.findAll(".stats-trend-point-group")).toHaveLength(12);

    // Annual goal ring: 1 finished book this year out of default 12
    expect(wrapper.find(".stats-goal-frac").text()).toContain("1");
    expect(wrapper.find(".stats-goal-frac").text()).toContain("/ 12");

    // Stepper persists target to localStorage
    const stepBtns = wrapper.findAll(".stats-goal-step-btn");
    await stepBtns[1].trigger("click"); // +1 → 13
    expect(wrapper.find(".stats-goal-frac").text()).toContain("/ 13");
    expect(localStorage.getItem("stats.annualGoal")).toBe("13");

    await stepBtns[0].trigger("click"); // -1 → 12
    expect(localStorage.getItem("stats.annualGoal")).toBe("12");
    wrapper.unmount();
  });

  it("exposes Reading Stats in GeneralSection startupView options and persists selection", async () => {
    const GeneralSection = (await import("./settings/GeneralSection.vue")).default;
    const { useUi } = await import("../stores/ui");
    const wrapper = mount(GeneralSection, {
      global: { plugins: makePlugins() },
    });
    await flushPromises();

    const ui = useUi();
    ui.setPref({ startupView: "stats" });
    expect(ui.prefs.startupView).toBe("stats");
    expect(localStorage.getItem("pref.startupView")).toBe("stats");
    expect(wrapper.html()).toContain("Reading Stats");
    wrapper.unmount();
  });
});
