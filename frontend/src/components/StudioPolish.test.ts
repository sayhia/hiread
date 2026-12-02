// Tests for Studio Polish & Feature Enhancements:
// - Clickable Sidebar stats footer navigation
// - HighlightsPane empty-state CTA back to library
// - HighlightCard quick-copy quote button + copied state
// - BookPreviewModal inline chapter search filter (> 8 chapters)
// - CommandPalette empty-state clear-search action
// - ReaderTypography modified reset highlight
//
// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createI18n } from "vue-i18n";
import en from "../locales/en.json";
import type { BookDetail, HighlightWithContext } from "../types";

const LONG_BOOK_DETAIL: BookDetail = {
  id: 42,
  title: "Designing Calm Software",
  author: "A. Studio",
  language: "en",
  publisher: "Atelier Press",
  format: "epub",
  fileName: "calm.epub",
  fileSize: 120_000,
  collectionId: null,
  hasCover: false,
  chapterCount: 12,
  charCount: 36_000,
  pageCount: 0,
  addedAt: "2026-08-05 12:00:00",
  lastReadAt: "2026-08-05 13:00:00",
  isFinished: false,
  isFavorite: false,
  percent: 0.25,
  tags: [],
  description: "A study of calm typography and software craft.",
  identifier: null,
  publishedAt: "2026",
  chapters: Array.from({ length: 12 }, (_, i) => ({
    index: i,
    title: i === 9 ? "Typography & Quiet Spacing" : `Chapter ${i + 1}`,
    level: 0,
    href: null,
    charCount: 3000,
  })),
  progress: { chapterIndex: 2, chapterRatio: 0.3, page: 1, percent: 0.25, updatedAt: "" },
};

const SAMPLE_HIGHLIGHT: HighlightWithContext = {
  id: 7,
  bookId: 42,
  chapterIndex: 0,
  quote: "Clarity comes from removing noise, not adding decoration.",
  prefix: "",
  suffix: "",
  textOffset: 0,
  color: "yellow",
  note: "",
  createdAt: new Date().toISOString(),
  bookTitle: "Designing Calm Software",
  bookAuthor: "A. Studio",
  chapterTitle: "Chapter 1",
};

vi.mock("../api", () => ({
  libraryCounts: vi.fn(async () => ({ all: 12, reading: 3, finished: 5, favorite: 2, highlights: 0 })),
  listCollections: vi.fn(async () => []),
  listTags: vi.fn(async () => []),
  listBooks: vi.fn(async () => []),
  getBook: vi.fn(async () => LONG_BOOK_DETAIL),
  coverBytes: vi.fn(async () => new Uint8Array()),
  listAllHighlights: vi.fn(async () => []),
  listBookHighlights: vi.fn(async () => []),
  listBookmarks: vi.fn(async () => []),
  searchHighlights: vi.fn(async () => []),
  searchLibrary: vi.fn(async () => []),
  exportSelectionMarkdown: vi.fn(async () => "/tmp/book-notes.md"),
  listInstalledFonts: vi.fn(async () => []),
  setBookFlag: vi.fn(async () => {}),
  setSetting: vi.fn(async () => {}),
  getSetting: vi.fn(async () => null),
  toggleFullscreen: vi.fn(async () => false),
  aiChat: vi.fn(() => {
    const p: any = Promise.resolve();
    p.cancel = () => {};
    return p;
  }),
  aiAsk: vi.fn(() => {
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

describe("Studio Polish & Feature Enhancements", () => {
  it("navigates to All / Reading / Finished when clicking Sidebar stats footer buttons", async () => {
    const Sidebar = (await import("./Sidebar.vue")).default;
    const { useUi } = await import("../stores/ui");
    const wrapper = mount(Sidebar, {
      global: { plugins: makePlugins() },
    });
    await flushPromises();

    const ui = useUi();
    const statBtns = wrapper.findAll(".sidebar-stats-foot button.sidebar-stat-item");
    expect(statBtns).toHaveLength(3);

    await statBtns[1].trigger("click");
    expect(ui.query.kind).toBe("reading");
    expect(statBtns[1].classes()).toContain("active");

    await statBtns[2].trigger("click");
    expect(ui.query.kind).toBe("finished");
    expect(statBtns[2].classes()).toContain("active");

    await statBtns[0].trigger("click");
    expect(ui.query.kind).toBe("all");
    wrapper.unmount();
  });

  it("renders a Browse Library CTA in HighlightsPane empty state that switches back to library", async () => {
    const HighlightsPane = (await import("./HighlightsPane.vue")).default;
    const { useUi } = await import("../stores/ui");
    const wrapper = mount(HighlightsPane, {
      global: { plugins: makePlugins() },
    });
    await flushPromises();

    const ui = useUi();
    ui.showHighlights();
    expect(ui.middlePane).toBe("highlights");

    const cta = wrapper.find(".hl-empty-state .empty-retry.primary");
    expect(cta.exists()).toBe(true);
    expect(cta.text()).toContain("Browse library");

    await cta.trigger("click");
    expect(ui.middlePane).toBe("library");
    expect(ui.query.kind).toBe("all");
    wrapper.unmount();
  });

  it("copies highlight quote on quick-copy button click without triggering card selection", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const HighlightCard = (await import("./HighlightCard.vue")).default;
    const wrapper = mount(HighlightCard, {
      props: { highlight: SAMPLE_HIGHLIGHT },
      global: { plugins: makePlugins() },
    });

    const copyBtn = wrapper.find(".hlc-copy-btn");
    expect(copyBtn.exists()).toBe(true);
    await copyBtn.trigger("click");
    await flushPromises();

    expect(writeText).toHaveBeenCalledWith(SAMPLE_HIGHLIGHT.quote);
    expect(copyBtn.classes()).toContain("copied");
    expect(wrapper.emitted("select")).toBeUndefined();
    wrapper.unmount();
  });

  it("filters chapters inline inside BookPreviewModal when a book has > 8 chapters", async () => {
    const BookPreviewModal = (await import("./BookPreviewModal.vue")).default;
    const wrapper = mount(BookPreviewModal, {
      props: { bookId: 42 },
      global: { plugins: makePlugins() },
    });
    await flushPromises();

    const filterInput = wrapper.find(".preview-toc-search input");
    expect(filterInput.exists()).toBe(true);

    // Initially shows first 6 chapters before expanding/filtering
    expect(wrapper.findAll(".preview-toc-row")).toHaveLength(6);

    await filterInput.setValue("Typography");
    await flushPromises();
    const matched = wrapper.findAll(".preview-toc-row");
    expect(matched).toHaveLength(1);
    expect(matched[0].text()).toContain("Typography & Quiet Spacing");

    await filterInput.setValue("nonexistent-xyz");
    await flushPromises();
    expect(wrapper.findAll(".preview-toc-row")).toHaveLength(0);
    expect(wrapper.find(".preview-toc-empty").text()).toContain("No matching chapters");

    // Clear button restores chapters
    await wrapper.find(".preview-toc-search-clear").trigger("click");
    await flushPromises();
    expect(wrapper.findAll(".preview-toc-row")).toHaveLength(6);
    wrapper.unmount();
  });

  it("shows a Clear search button in CommandPalette when a query matches nothing", async () => {
    const CommandPalette = (await import("./CommandPalette.vue")).default;
    const wrapper = mount(CommandPalette, {
      props: { open: true },
      global: { plugins: makePlugins() },
      attachTo: document.body,
    });
    await flushPromises();

    const input = document.body.querySelector<HTMLInputElement>(".cp-input input")!;
    input.value = "zz-not-a-real-command";
    input.dispatchEvent(new Event("input"));
    await flushPromises();

    const clearBtn = document.body.querySelector<HTMLButtonElement>(".cp-empty .empty-retry");
    expect(clearBtn).not.toBeNull();
    clearBtn!.click();
    await flushPromises();

    expect(input.value).toBe("");
    expect(document.body.querySelectorAll(".cp-item").length).toBeGreaterThan(0);
    wrapper.unmount();
  });

  it("marks ReaderTypography reset button as modified when a reading setting changes", async () => {
    const ReaderTypography = (await import("./reader/shared/ReaderTypography.vue")).default;
    const { useUi } = await import("../stores/ui");
    const wrapper = mount(ReaderTypography, {
      props: { bookId: 42, onClose: () => {}, onOpenSettings: () => {} },
      global: { plugins: makePlugins() },
    });
    await flushPromises();

    const ui = useUi();
    const resetBtn = wrapper.find(".rp-reset");
    expect(resetBtn.classes()).not.toContain("modified");

    ui.setReading("readerSize", 21);
    await flushPromises();
    expect(resetBtn.classes()).toContain("modified");
    expect(resetBtn.attributes("disabled")).toBeUndefined();
    wrapper.unmount();
  });

  it("exposes smart-shelf quick-jump actions in CommandPalette", async () => {
    const CommandPalette = (await import("./CommandPalette.vue")).default;
    const wrapper = mount(CommandPalette, {
      props: { open: true },
      global: { plugins: makePlugins() },
      attachTo: document.body,
    });
    await flushPromises();

    const input = document.body.querySelector<HTMLInputElement>(".cp-input input")!;
    input.value = "Go to Reading";
    input.dispatchEvent(new Event("input"));
    await flushPromises();

    const items = Array.from(document.body.querySelectorAll<HTMLElement>(".cp-item"));
    const target = items.find((el) => el.textContent?.includes("Go to Reading"));
    expect(target).toBeDefined();
    target!.click();
    await flushPromises();

    expect(wrapper.emitted("action")?.[0]).toEqual(["view-reading"]);
    wrapper.unmount();
  });

  it("supports Copy quote and Ask AI actions directly from HighlightPopover", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const HighlightPopover = (await import("./HighlightPopover.vue")).default;
    const { useUi } = await import("../stores/ui");
    const onClose = vi.fn();
    const wrapper = mount(HighlightPopover, {
      props: {
        pending: { quote: "Simplicity is prerequisite for reliability." },
        x: 100,
        y: 120,
        onClose,
      },
      global: { plugins: makePlugins() },
      attachTo: document.body,
    });
    await flushPromises();

    // Copy quote copies without closing popover
    const copyBtn = document.body.querySelector<HTMLButtonElement>('.hl-popover-actions button[aria-label="Copy quote"]')!;
    expect(copyBtn).not.toBeNull();
    copyBtn.click();
    await flushPromises();
    expect(writeText).toHaveBeenCalledWith("Simplicity is prerequisite for reliability.");
    expect(onClose).not.toHaveBeenCalled();

    // Ask AI triggers ui.requestAi with ask mode + quote prompt and closes popover
    const askBtn = document.body.querySelector<HTMLButtonElement>(".hl-ask-ai-btn")!;
    expect(askBtn).not.toBeNull();
    askBtn.click();
    await flushPromises();

    const ui = useUi();
    expect(onClose).toHaveBeenCalled();
    expect(ui.aiRequest?.mode).toBe("ask");
    expect(ui.aiRequest?.prompt).toContain("Simplicity is prerequisite for reliability.");
    wrapper.unmount();
  });

  it("filters HighlightsPane to annotated highlights when clicking the Bento annotated pill", async () => {
    const api = await import("../api");
    (api.listAllHighlights as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      { ...SAMPLE_HIGHLIGHT, id: 1, quote: "First quote without note", note: "" },
      { ...SAMPLE_HIGHLIGHT, id: 2, quote: "Second quote with note", note: "Key insight here" },
    ]);

    const HighlightsPane = (await import("./HighlightsPane.vue")).default;
    const wrapper = mount(HighlightsPane, {
      global: { plugins: makePlugins() },
    });
    await flushPromises();

    expect(wrapper.findAll(".hl-card")).toHaveLength(2);
    const annotatedPill = wrapper.find(".hl-bento-pill-btn");
    expect(annotatedPill.exists()).toBe(true);
    await annotatedPill.trigger("click");
    await flushPromises();

    expect(annotatedPill.classes()).toContain("active");
    expect(wrapper.findAll(".hl-card")).toHaveLength(1);
    expect(wrapper.find(".hl-card").text()).toContain("Second quote with note");

    // Clicking again restores both
    await annotatedPill.trigger("click");
    await flushPromises();
    expect(wrapper.findAll(".hl-card")).toHaveLength(2);
    wrapper.unmount();
  });

  it("jumps to matching custom shelves and tags from CommandPalette", async () => {
    const api = await import("../api");
    (api.listCollections as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      { id: 5, name: "Systems Thinking", position: 0, bookCount: 4 },
    ]);
    (api.listTags as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      { id: 9, name: "systems-design", color: "blue", position: 0, bookCount: 2 },
    ]);

    const CommandPalette = (await import("./CommandPalette.vue")).default;
    const { useUi } = await import("../stores/ui");
    const wrapper = mount(CommandPalette, {
      props: { open: true },
      global: { plugins: makePlugins() },
      attachTo: document.body,
    });
    await flushPromises();

    const input = document.body.querySelector<HTMLInputElement>(".cp-input input")!;
    input.value = "systems";
    input.dispatchEvent(new Event("input"));
    await flushPromises();

    const items = Array.from(document.body.querySelectorAll<HTMLElement>(".cp-item"));
    const shelfItem = items.find((el) => el.textContent?.includes("Systems Thinking"));
    const tagItem = items.find((el) => el.textContent?.includes("#systems-design"));
    expect(shelfItem).toBeDefined();
    expect(tagItem).toBeDefined();

    shelfItem!.click();
    await flushPromises();
    const ui = useUi();
    expect(ui.query).toEqual({ kind: "collection", value: 5 });
    expect(ui.queryLabel).toBe("Systems Thinking");
    wrapper.unmount();
  });

  it("copies book citation and opens reader from BookDetailsDialog", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const BookDetailsDialog = (await import("./BookDetailsDialog.vue")).default;
    const { useUi } = await import("../stores/ui");
    const wrapper = mount(BookDetailsDialog, {
      props: { bookId: 42 },
      global: { plugins: makePlugins() },
    });
    await flushPromises();

    const copyBtn = wrapper.find(".book-details-copy-btn");
    expect(copyBtn.exists()).toBe(true);
    await copyBtn.trigger("click");
    await flushPromises();
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("Designing Calm Software"));

    const readBtn = wrapper.find(".book-details-read-btn");
    expect(readBtn.exists()).toBe(true);
    await readBtn.trigger("click");
    await flushPromises();
    const ui = useUi();
    expect(ui.selectedBookId).toBe(42);
    expect(wrapper.emitted("close")).toBeTruthy();
    wrapper.unmount();
  });

  it("emits filter-book and ask-ai from HighlightCard without triggering select", async () => {
    const HighlightCard = (await import("./HighlightCard.vue")).default;
    const wrapper = mount(HighlightCard, {
      props: { highlight: SAMPLE_HIGHLIGHT },
      global: { plugins: makePlugins() },
    });

    await wrapper.find(".hlc-article-btn").trigger("click");
    expect(wrapper.emitted("filter-book")?.[0]).toEqual(["Designing Calm Software"]);
    expect(wrapper.emitted("select")).toBeUndefined();

    await wrapper.find(".hlc-ai-btn").trigger("click");
    expect(wrapper.emitted("ask-ai")?.[0]).toEqual([SAMPLE_HIGHLIGHT]);
    expect(wrapper.emitted("select")).toBeUndefined();
    wrapper.unmount();
  });

  it("runs preset prompts against Chat mode in AIAssistant instead of Ask mode", async () => {
    const api = await import("../api");
    const AIAssistant = (await import("./AIAssistant.vue")).default;
    const wrapper = mount(AIAssistant, {
      props: { initialMode: "chat", bookId: 42 },
      global: { plugins: makePlugins() },
      attachTo: document.body,
    });
    await flushPromises();

    const firstPreset = document.body.querySelector<HTMLButtonElement>(".ai-asst-preset")!;
    expect(firstPreset).not.toBeNull();
    firstPreset.click();
    await flushPromises();

    expect(api.aiChat).toHaveBeenCalledTimes(1);
    expect(api.aiAsk).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it("exports book notes from TocPane Notes tab", async () => {
    const api = await import("../api");
    (api.listBookHighlights as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      {
        id: 1,
        bookId: 42,
        chapterIndex: 0,
        quote: "Quiet spacing lets the reader breathe.",
        prefix: "",
        suffix: "",
        textOffset: 0,
        color: "yellow",
        note: "",
        createdAt: new Date().toISOString(),
      },
    ]);

    const TocPane = (await import("./reader/shared/TocPane.vue")).default;
    const wrapper = mount(TocPane, {
      props: {
        chapters: LONG_BOOK_DETAIL.chapters,
        current: 0,
        bookId: 42,
        sections: [],
        activeSection: -1,
      },
      global: { plugins: makePlugins() },
    });
    await flushPromises();

    const tabs = wrapper.findAll('.toc-tabs [role="tab"]');
    const notesTab = tabs[tabs.length - 1];
    await notesTab.trigger("click");
    await flushPromises();

    const exportBtn = wrapper.find(".toc-head .toc-locate-btn");
    expect(exportBtn.exists()).toBe(true);
    expect(exportBtn.text()).toContain("Export");
    await exportBtn.trigger("click");
    await flushPromises();
    expect(api.exportSelectionMarkdown).toHaveBeenCalledWith([1]);
    wrapper.unmount();
  });
});
