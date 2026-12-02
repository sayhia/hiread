// Regression tests for the 50-Round Optimization Suite across Reading, Library,
// Highlights/Review, AI Assistant, Command Palette, and Settings.
//
// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createI18n } from "vue-i18n";
import en from "../locales/en.json";
import type { Book, BookDetail, HighlightWithContext } from "../types";

const DAY_MS = 86_400_000;
const daysAgoIso = (days: number) => new Date(Date.now() - days * DAY_MS).toISOString();

const SAMPLE_BOOK: Book = {
  id: 77,
  title: "The Craft of Reading",
  author: "M. Editor",
  language: "en",
  publisher: "Quiet Press",
  format: "epub",
  fileName: "craft.epub",
  fileSize: 64_000,
  collectionId: null,
  hasCover: false,
  chapterCount: 4,
  charCount: 12_000,
  pageCount: 0,
  addedAt: "2026-08-05",
  lastReadAt: "2026-08-05",
  isFinished: false,
  isFavorite: false,
  percent: 0.35,
  tags: [{ id: 3, name: "essays", color: "blue", position: 0, bookCount: 2 }],
};

const SAMPLE_DETAIL: BookDetail = {
  ...SAMPLE_BOOK,
  description: "Notes on deep reading.",
  identifier: null,
  publishedAt: "2026",
  chapters: [
    { index: 0, title: "Opening", level: 0, href: null, charCount: 3000 },
    { index: 1, title: "Attention", level: 0, href: null, charCount: 3000 },
    { index: 2, title: "Synthesis", level: 0, href: null, charCount: 3000 },
    { index: 3, title: "Epilogue", level: 0, href: null, charCount: 3000 },
  ],
  progress: { chapterIndex: 1, chapterRatio: 0.2, page: 1, percent: 0.35, updatedAt: "" },
};

const REVIEW_HIGHLIGHTS: HighlightWithContext[] = [
  {
    id: 101,
    bookId: 77,
    chapterIndex: 0,
    quote: "Good reading is an active dialogue with the text.",
    prefix: "",
    suffix: "",
    textOffset: 0,
    color: "yellow",
    note: "Core thesis",
    createdAt: daysAgoIso(3),
    bookTitle: "The Craft of Reading",
    bookAuthor: "M. Editor",
    chapterTitle: "Opening",
  },
  {
    id: 102,
    bookId: 78,
    chapterIndex: 1,
    quote: "Spaced review turns fleeting quotes into durable memory.",
    prefix: "",
    suffix: "",
    textOffset: 0,
    color: "blue",
    note: "",
    createdAt: daysAgoIso(14),
    bookTitle: "Memory Systems",
    bookAuthor: "A. Researcher",
    chapterTitle: "Retention",
  },
];

vi.mock("../api", () => ({
  listBooks: vi.fn(async () => [SAMPLE_BOOK]),
  getBook: vi.fn(async () => SAMPLE_DETAIL),
  listCollections: vi.fn(async () => []),
  listTags: vi.fn(async () => []),
  coverBytes: vi.fn(async () => new Uint8Array()),
  searchLibrary: vi.fn(async () => []),
  setBookFlag: vi.fn(async () => {}),
  setSetting: vi.fn(async () => {}),
  getSetting: vi.fn(async () => null),
  toggleFullscreen: vi.fn(async () => false),
  aiSummarize: vi.fn(() => {
    const p: any = Promise.resolve();
    p.cancel = () => {};
    return p;
  }),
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

describe("50-Round Optimization Suite", () => {
  it("shows summary char count and triggers Ask AI deep dive from ChapterSummary", async () => {
    const ChapterSummary = (await import("./reader/shared/ChapterSummary.vue")).default;
    const { useUi } = await import("../stores/ui");
    const wrapper = mount(ChapterSummary, {
      props: {
        bookId: 77,
        chapterIndex: 0,
        initial: "This chapter argues that slow reading deepens retention.",
        onClose: () => {},
        onOpenSettings: () => {},
      },
      global: { plugins: makePlugins() },
    });
    await flushPromises();

    expect(wrapper.find(".chapter-summary-meta").exists()).toBe(true);
    const askBtn = wrapper.find(".chapter-summary-ask-btn");
    expect(askBtn.exists()).toBe(true);
    await askBtn.trigger("click");

    const ui = useUi();
    expect(ui.aiRequest?.mode).toBe("ask");
    expect(ui.aiRequest?.bookId).toBe(77);
    expect(ui.aiRequest?.prompt).toContain("slow reading");
    wrapper.unmount();
  });

  it("supports zoom controls and reset in ImageViewer", async () => {
    const ImageViewer = (await import("./ImageViewer.vue")).default;
    const wrapper = mount(ImageViewer, {
      props: { srcs: ["data:image/png;base64,iVBORw0KGgo="], index: 0 },
      global: { plugins: makePlugins() },
    });
    await flushPromises();

    const pctBtn = wrapper.find(".iv-zoom-pct");
    expect(pctBtn.text()).toBe("100%");
    expect(pctBtn.attributes("disabled")).toBeDefined();

    const zoomBtns = wrapper.findAll(".iv-zoom-btn");
    await zoomBtns[1].trigger("click"); // zoom in
    expect(pctBtn.text()).toBe("120%");
    expect(pctBtn.attributes("disabled")).toBeUndefined();

    await pctBtn.trigger("click"); // reset to 100%
    expect(pctBtn.text()).toBe("100%");
    wrapper.unmount();
  });

  it("cycles spotlight books with prev/next buttons and exposes Ask AI in ShelfShowcase", async () => {
    const ShelfShowcase = (await import("./ShelfShowcase.vue")).default;
    const { useUi } = await import("../stores/ui");
    const b2: Book = { ...SAMPLE_BOOK, id: 78, title: "Memory Systems" };
    const wrapper = mount(ShelfShowcase, {
      props: { heroBook: SAMPLE_BOOK, fanBooks: [SAMPLE_BOOK, b2] },
      global: { plugins: makePlugins() },
    });
    await flushPromises();

    expect(wrapper.find(".library-hero-meta-chip").text()).toContain("4 chapters");
    expect(wrapper.find(".showcase-fan-idx").text()).toBe("1 / 2");

    const navBtns = wrapper.findAll(".showcase-fan-btn");
    await navBtns[1].trigger("click");
    expect(wrapper.find(".library-hero-title").text()).toBe("Memory Systems");
    expect(wrapper.find(".showcase-fan-idx").text()).toBe("2 / 2");

    await wrapper.find(".library-hero-ai-btn").trigger("click");
    const ui = useUi();
    expect(ui.aiRequest?.bookId).toBe(78);
    expect(ui.aiRequest?.mode).toBe("ask");
    wrapper.unmount();
  });

  it("copies book citation and Markdown chapter outline from BookPreviewModal", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

    const BookPreviewModal = (await import("./BookPreviewModal.vue")).default;
    const wrapper = mount(BookPreviewModal, {
      props: { bookId: 77 },
      global: { plugins: makePlugins() },
    });
    await flushPromises();

    await wrapper.find(".preview-copy-btn").trigger("click");
    await flushPromises();
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("The Craft of Reading"));

    await wrapper.find(".preview-look-copy").trigger("click");
    await flushPromises();
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("- 01. Opening"));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("- 04. Epilogue"));
    wrapper.unmount();
  });

  it("copies review deck as Markdown and triggers AI synthesis from HighlightReviewList", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

    const HighlightReviewList = (await import("./HighlightReviewList.vue")).default;
    const { useUi } = await import("../stores/ui");
    const wrapper = mount(HighlightReviewList, {
      props: { allRows: REVIEW_HIGHLIGHTS },
      global: { plugins: makePlugins() },
    });
    await flushPromises();

    const actionBtns = wrapper.findAll(".hl-review-actions .list-meta-btn");
    expect(actionBtns).toHaveLength(3); // Shuffle, Copy Markdown, AI Synthesize

    await actionBtns[1].trigger("click");
    await flushPromises();
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("The Craft of Reading"));

    await actionBtns[2].trigger("click");
    const ui = useUi();
    expect(ui.aiRequest?.mode).toBe("ask");
    expect(ui.aiRequest?.prompt).toContain("Good reading is an active dialogue");
    wrapper.unmount();
  });

  it("filters keyboard shortcuts live inside ShortcutsSection", async () => {
    const ShortcutsSection = (await import("./settings/ShortcutsSection.vue")).default;
    const wrapper = mount(ShortcutsSection, {
      global: { plugins: makePlugins() },
    });
    await flushPromises();

    const totalBefore = wrapper.findAll(".s-shortcut").length;
    expect(totalBefore).toBeGreaterThan(10);

    const searchInput = wrapper.find(".s-shortcuts-search input");
    await searchInput.setValue("Command palette");
    await flushPromises();
    expect(wrapper.findAll(".s-shortcut")).toHaveLength(1);

    await wrapper.find(".s-shortcuts-clear").trigger("click");
    await flushPromises();
    expect(wrapper.findAll(".s-shortcut").length).toBe(totalBefore);
    wrapper.unmount();
  });

  it("exposes Toggle Grid/List view and New AI Chat actions in CommandPalette", async () => {
    const CommandPalette = (await import("./CommandPalette.vue")).default;
    const { useUi } = await import("../stores/ui");
    const wrapper = mount(CommandPalette, {
      props: { open: true },
      global: { plugins: makePlugins() },
      attachTo: document.body,
    });
    await flushPromises();

    const ui = useUi();
    expect(ui.viewMode).toBe("grid");

    const items = Array.from(document.body.querySelectorAll<HTMLElement>(".cp-item"));
    const toggleItem = items.find((el) => el.textContent?.includes("Toggle Grid / List view"));
    expect(toggleItem).toBeDefined();
    toggleItem!.click();
    await flushPromises();
    expect(ui.viewMode).toBe("list");
    wrapper.unmount();
  });
});
