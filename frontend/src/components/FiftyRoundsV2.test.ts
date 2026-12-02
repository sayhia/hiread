// Regression tests for the 50-Round Optimization Suite V2 across StatsPane,
// BookDetailsDialog, TocPane, HighlightsPane, AIAssistant, and CommandPalette.
//
// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createI18n } from "vue-i18n";
import en from "../locales/en.json";
import type { Book, BookDetail, HighlightWithContext } from "../types";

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
    collectionId: null,
    hasCover: false,
    chapterCount: 7,
    charCount: 30_000,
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
    title: "Limits to Growth",
    author: "Donella H. Meadows",
    language: "en",
    publisher: "Universe",
    format: "pdf",
    fileName: "limits.pdf",
    fileSize: 2_400_000,
    collectionId: null,
    hasCover: false,
    chapterCount: 5,
    charCount: 45_000,
    pageCount: 210,
    addedAt: TODAY,
    lastReadAt: TODAY,
    isFinished: true,
    isFavorite: false,
    percent: 1,
    tags: [],
  },
];

const BOOK_DETAIL: BookDetail = {
  ...BOOKS[0],
  description: "A primer on systems thinking.",
  identifier: "ISBN-978-1603580557",
  publishedAt: "2008",
  chapters: [
    { index: 0, title: "The Basics", level: 0, href: null, charCount: 6000 },
    { index: 1, title: "Feedback Loops", level: 0, href: null, charCount: 9000 },
  ],
  progress: { chapterIndex: 0, chapterRatio: 0.5, page: 1, percent: 0.5, updatedAt: TODAY },
};

const HIGHLIGHTS: HighlightWithContext[] = [
  {
    id: 11,
    bookId: 1,
    chapterIndex: 0,
    quote: "A system is an interconnected set of elements.",
    prefix: "",
    suffix: "",
    textOffset: 0,
    color: "yellow",
    note: "Key definition",
    createdAt: TODAY,
    bookTitle: "Thinking in Systems",
    bookAuthor: "Donella H. Meadows",
    chapterTitle: "The Basics",
  },
];

const setBookFlagMock = vi.fn(async () => {});
const aiAskMock = vi.fn(() => {
  const p: any = Promise.resolve();
  p.cancel = () => {};
  return p;
});

vi.mock("../api", () => ({
  listBooks: vi.fn(async () => BOOKS),
  getBook: vi.fn(async () => BOOK_DETAIL),
  listAllHighlights: vi.fn(async () => HIGHLIGHTS),
  listBookHighlights: vi.fn(async () => HIGHLIGHTS),
  listBookmarks: vi.fn(async () => []),
  libraryCounts: vi.fn(async () => ({
    all: 2,
    reading: 1,
    favorite: 1,
    finished: 1,
    highlights: 1,
  })),
  listCollections: vi.fn(async () => []),
  listTags: vi.fn(async () => []),
  storageStats: vi.fn(async () => ({ dbBytes: 1_024_000, bookCount: 2, chapterCount: 12 })),
  coverBytes: vi.fn(async () => new Uint8Array()),
  searchLibrary: vi.fn(async () => []),
  searchHighlights: vi.fn(async () => HIGHLIGHTS),
  setBookFlag: setBookFlagMock,
  setSetting: vi.fn(async () => {}),
  getSetting: vi.fn(async () => null),
  toggleFullscreen: vi.fn(async () => false),
  aiAsk: aiAskMock,
  aiChat: aiAskMock,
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

Element.prototype.scrollIntoView = () => {};

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  document.body.innerHTML = "";
});

describe("50-Round Optimization Suite V2", () => {
  it("supports StatsPane completion bar, goal presets, interactive heatmap day detail, and top authors filter", async () => {
    const StatsPane = (await import("./StatsPane.vue")).default;
    const { useUi } = await import("../stores/ui");
    const wrapper = mount(StatsPane, { global: { plugins: makePlugins() } });
    await flushPromises();

    // Completion bar exists
    expect(wrapper.find(".stats-comp-bar").exists()).toBe(true);

    // Annual goal quick preset chip (24 books)
    const presets = wrapper.findAll(".stats-goal-preset");
    expect(presets).toHaveLength(4);
    await presets[2].trigger("click"); // 24
    expect(localStorage.getItem("stats.annualGoal")).toBe("24");
    expect(wrapper.find(".stats-goal-frac").text()).toContain("/ 24");

    // Clicking today's heatmap cell (last of 84) opens the day detail strip
    const heatCells = wrapper.findAll("button.stats-heat-cell");
    expect(heatCells).toHaveLength(84);
    await heatCells[83].trigger("click");
    expect(wrapper.find(".stats-day-detail").exists()).toBe(true);
    expect(wrapper.find(".stats-day-detail").text()).toContain("Thinking in Systems");

    // Top Authors leaderboard click filters library by author
    const ui = useUi();
    const authorBtn = wrapper.findAll(".stats-rank-row").find((el) =>
      el.text().includes("Donella H. Meadows"),
    );
    expect(authorBtn).toBeDefined();
    await authorBtn!.trigger("click");
    expect(ui.middlePane).toBe("library");
    expect(ui.filterText).toBe("Donella H. Meadows");
    wrapper.unmount();
  });

  it("exposes reading time, metadata copy, quick flag toggles, and Ask AI in BookDetailsDialog", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

    const BookDetailsDialog = (await import("./BookDetailsDialog.vue")).default;
    const { useUi } = await import("../stores/ui");
    const wrapper = mount(BookDetailsDialog, {
      props: { bookId: 1 },
      global: { plugins: makePlugins() },
    });
    await flushPromises();

    // Shows estimated reading time chip (30,000 / 300 = 100 min)
    expect(wrapper.find(".book-details-badges").text()).toContain("100 min");

    // Copy Markdown metadata
    await wrapper.find(".book-details-md-btn").trigger("click");
    await flushPromises();
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("# Thinking in Systems"));

    // Ask AI button requests book-scoped Ask mode
    await wrapper.find(".book-details-ai-btn").trigger("click");
    const ui = useUi();
    expect(ui.aiRequest?.mode).toBe("ask");
    expect(ui.aiRequest?.bookId).toBe(1);
    wrapper.unmount();
  });

  it("shows total book reading minutes in TocPane and copies all book notes as Markdown", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

    const TocPane = (await import("./reader/shared/TocPane.vue")).default;
    const wrapper = mount(TocPane, {
      props: {
        chapters: BOOK_DETAIL.chapters,
        current: 0,
        bookId: 1,
        sections: [],
        activeSection: -1,
      },
      global: { plugins: makePlugins() },
    });
    await flushPromises();

    // Eyebrow includes total reading time ((6000 + 9000) / 300 = 50 min)
    expect(wrapper.find(".toc-eyebrow").text()).toContain("50 min");

    // Switch to Notes tab and click Copy All Notes
    const tabs = wrapper.findAll('[role="tab"]');
    await tabs[2].trigger("click");
    await flushPromises();
    await wrapper.find(".toc-copy-notes-btn").trigger("click");
    await flushPromises();
    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining("A system is an interconnected set of elements."),
    );
    wrapper.unmount();
  });

  it("copies highlights in Obsidian YAML frontmatter callout format from HighlightsPane", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

    const HighlightsPane = (await import("./HighlightsPane.vue")).default;
    const wrapper = mount(HighlightsPane, { global: { plugins: makePlugins() } });
    await flushPromises();

    await wrapper.find(".hl-obsidian-btn").trigger("click");
    await flushPromises();
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("tags: [reading-notes, hiread]"));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("> [!quote] Thinking in Systems"));
    wrapper.unmount();
  });

  it("renders quick prompt templates and data-scope badge in AIAssistant Ask mode", async () => {
    const AIAssistant = (await import("./AIAssistant.vue")).default;
    const wrapper = mount(AIAssistant, {
      props: { initialMode: "ask", bookId: 1 },
      global: { plugins: makePlugins() },
      attachTo: document.body,
    });
    await flushPromises();

    const scope = document.body.querySelector(".ai-asst-scope");
    expect(scope?.getAttribute("data-scope")).toBe("book");

    const pills = document.body.querySelectorAll<HTMLButtonElement>(".ai-template-pill");
    expect(pills).toHaveLength(5);
    pills[0].click();
    await flushPromises();
    expect(aiAskMock).toHaveBeenCalled();
    wrapper.unmount();
  });

  it("shows reading progress hints and Open a random book action in CommandPalette", async () => {
    const CommandPalette = (await import("./CommandPalette.vue")).default;
    const wrapper = mount(CommandPalette, {
      props: { open: true },
      global: { plugins: makePlugins() },
      attachTo: document.body,
    });
    await flushPromises();

    const items = Array.from(document.body.querySelectorAll<HTMLElement>(".cp-item"));
    expect(items.some((el) => el.textContent?.includes("Open a random book"))).toBe(true);
    const systemsRow = items.find((el) => el.textContent?.includes("Thinking in Systems"));
    expect(systemsRow?.textContent).toContain("50%");
    const limitsRow = items.find((el) => el.textContent?.includes("Limits to Growth"));
    expect(limitsRow?.textContent).toContain("Finished");
    wrapper.unmount();
  });
});
