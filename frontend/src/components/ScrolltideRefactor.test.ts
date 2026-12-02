// Tests for Scrolltide Phase 2 & 3 refactor: Look-Inside TOC index,
// Highlights Bento telemetry strip & interactive color spectrum filter, and
// Review deck summary badge.
//
// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createI18n } from "vue-i18n";
import en from "../locales/en.json";
import type { Chapter, HighlightWithContext } from "../types";

const DAY_MS = 86_400_000;
const daysAgoIso = (days: number) => new Date(Date.now() - days * DAY_MS).toISOString();

const HIGHLIGHTS: HighlightWithContext[] = [
  {
    id: 1,
    bookId: 10,
    chapterIndex: 0,
    quote: "First golden insight",
    prefix: "",
    suffix: "",
    textOffset: 0,
    color: "yellow",
    note: "Key takeaway",
    createdAt: daysAgoIso(3),
    bookTitle: "Walden",
    bookAuthor: "Thoreau",
    chapterTitle: "Economy",
  },
  {
    id: 2,
    bookId: 10,
    chapterIndex: 1,
    quote: "Second azure reflection",
    prefix: "",
    suffix: "",
    textOffset: 20,
    color: "blue",
    note: "",
    createdAt: daysAgoIso(14),
    bookTitle: "Walden",
    bookAuthor: "Thoreau",
    chapterTitle: "Solitude",
  },
  {
    id: 3,
    bookId: 11,
    chapterIndex: 0,
    quote: "Third yellow note",
    prefix: "",
    suffix: "",
    textOffset: 40,
    color: "yellow",
    note: "Remember this",
    createdAt: daysAgoIso(60),
    bookTitle: "Deep Work",
    bookAuthor: "Cal Newport",
    chapterTitle: "Rules",
  },
];

vi.mock("../api", () => ({
  listBooks: vi.fn(async () => []),
  getBook: vi.fn(async () => ({
    id: 1, title: "Walden", author: "Thoreau", language: "en", publisher: null,
    format: "epub", fileName: "walden.epub", fileSize: 2048, collectionId: null,
    hasCover: false, chapterCount: 5, charCount: 10000, pageCount: 0,
    addedAt: "2026-08-05", lastReadAt: "2026-08-05", isFinished: false, isFavorite: false,
    percent: 0.4, tags: [], chapters: [], description: null, identifier: null, publishedAt: null,
  })),
  listCollections: vi.fn(async () => []),
  listTags: vi.fn(async () => []),
  listInstalledFonts: vi.fn(async () => []),
  listAllHighlights: vi.fn(async () => HIGHLIGHTS),
  searchHighlights: vi.fn(async () => HIGHLIGHTS),
  exportSelectionMarkdown: vi.fn(async () => "/tmp/out.md"),
  deleteHighlight: vi.fn(async () => {}),
  deleteHighlights: vi.fn(async () => {}),
  updateHighlightNote: vi.fn(async () => {}),
  setHighlightColor: vi.fn(async () => {}),
  listBookmarks: vi.fn(async () => []),
  listBookHighlights: vi.fn(async () => []),
  searchLibrary: vi.fn(async () => []),
  coverBytes: vi.fn(async () => new Uint8Array()),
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
  getSetting: vi.fn(async () => null),
  setSetting: vi.fn(async () => {}),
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
});

describe("Scrolltide Phase 2 & 3 Refactor", () => {
  it("renders Look-Inside chapter index numbers and dotted leaders in TocPane", async () => {
    const TocPane = (await import("./reader/shared/TocPane.vue")).default;
    const chapters: Chapter[] = [
      { index: 0, title: "Economy", level: 0, href: null, charCount: 900 },
      { index: 1, title: "Solitude", level: 0, href: null, charCount: 600 },
    ];
    const wrapper = mount(TocPane, {
      props: { chapters, current: 0, bookId: 10, sections: [], activeSection: -1 },
      global: { plugins: makePlugins() },
    });
    await flushPromises();

    expect(wrapper.find(".toc-eyebrow").text()).toContain("2");
    const nums = wrapper.findAll(".toc-item-num");
    expect(nums).toHaveLength(2);
    expect(nums[0].text()).toBe("01");
    expect(nums[1].text()).toBe("02");
    expect(wrapper.findAll(".toc-item-leader")).toHaveLength(2);
    wrapper.unmount();
  });

  it("renders Bento telemetry strip in HighlightsPane and filters via color spectrum segments", async () => {
    const HighlightsPane = (await import("./HighlightsPane.vue")).default;
    const wrapper = mount(HighlightsPane, {
      global: { plugins: makePlugins() },
    });
    await flushPromises();

    const strip = wrapper.find(".hl-bento-strip");
    expect(strip.exists()).toBe(true);
    // 3 total highlights, 2 with notes, 2 distinct books, top book "Walden"
    const nums = strip.findAll(".hl-bento-num").map((n) => n.text());
    expect(nums).toEqual(["3", "2"]);
    expect(strip.text()).toContain("2 annotated");
    expect(strip.text()).toContain("Walden");

    // Clicking a color segment filters the highlight cards
    const segs = strip.findAll(".hl-bento-seg");
    expect(segs).toHaveLength(2); // yellow and blue
    await segs[1].trigger("click"); // blue -> 1 highlight
    await flushPromises();
    expect(wrapper.findAll(".hl-card")).toHaveLength(1);

    // Clicking again clears the color filter
    await segs[1].trigger("click");
    await flushPromises();
    expect(wrapper.findAll(".hl-card")).toHaveLength(3);

    // Switch to Review tab and verify deck summary badge & numbered bucket badges
    const reviewTab = wrapper.findAll('[role="tab"]')[1];
    await reviewTab.trigger("click");
    await flushPromises();
    expect(wrapper.find(".hl-review-deck-pill").text()).toContain("3");
    expect(wrapper.findAll(".hl-group-num")[0].text()).toBe("01");
    wrapper.unmount();
  });

  it("renders group count pills in CommandPalette and numbered prompt cards in AIAssistant", async () => {
    const CommandPalette = (await import("./CommandPalette.vue")).default;
    const cp = mount(CommandPalette, {
      props: { open: true },
      global: { plugins: makePlugins() },
      attachTo: document.body,
    });
    await flushPromises();
    const cpDialog = document.body.querySelector(".cp");
    expect(cpDialog?.getAttribute("role")).toBe("dialog");
    expect(cpDialog?.getAttribute("aria-modal")).toBe("true");
    const counts = document.body.querySelectorAll(".cp-group-count");
    expect(counts.length).toBeGreaterThan(0);

    const cpInput = document.body.querySelector<HTMLInputElement>(".cp-input input");
    expect(cpInput).not.toBeNull();
    cpInput!.value = "zzzz-no-match";
    cpInput!.dispatchEvent(new Event("input"));
    await flushPromises();
    expect(document.body.querySelectorAll(".cp-group-count").length).toBe(0);
    cp.unmount();

    const HighlightReviewList = (await import("./HighlightReviewList.vue")).default;
    const emptyReview = mount(HighlightReviewList, {
      props: { allRows: [] },
      global: { plugins: makePlugins() },
    });
    expect(emptyReview.find(".list-meta-btn").attributes("disabled")).toBeDefined();
    emptyReview.unmount();

    const AIAssistant = (await import("./AIAssistant.vue")).default;
    const ai = mount(AIAssistant, {
      props: { initialMode: "ask", bookId: 10 },
      global: { plugins: makePlugins() },
      attachTo: document.body,
    });
    await flushPromises();
    expect(document.body.querySelector(".ai-asst-scope")?.textContent?.trim()).toBe("BOOK CONTEXT");
    const presetNums = Array.from(document.body.querySelectorAll(".ai-asst-preset-num")).map((el) =>
      el.textContent?.trim(),
    );
    expect(presetNums).toEqual(["01", "02", "03", "04"]);
    ai.unmount();
  });

  it("supports keyboard arrow cycling across ShelfShowcase 3D fanned books", async () => {
    const ShelfShowcase = (await import("./ShelfShowcase.vue")).default;
    const b1 = {
      id: 1, title: "Book One", author: "Author A", language: "en", publisher: null,
      format: "epub" as const, fileName: "1.epub", fileSize: 1000, collectionId: null,
      hasCover: false, chapterCount: 3, charCount: 900, pageCount: 0,
      addedAt: "2026-08-05", lastReadAt: "2026-08-05", isFinished: false, isFavorite: false,
      percent: 0.4, tags: [],
    };
    const b2 = { ...b1, id: 2, title: "Book Two", percent: 0.2 };
    const b3 = { ...b1, id: 3, title: "Book Three", percent: 0.1 };
    const wrapper = mount(ShelfShowcase, {
      props: { heroBook: b1, fanBooks: [b1, b2, b3] },
      global: { plugins: makePlugins() },
    });
    await flushPromises();

    expect(wrapper.find(".library-hero-title").text()).toBe("Book One");
    const fan = wrapper.find(".showcase-fan");
    await fan.trigger("keydown", { key: "ArrowRight" });
    expect(wrapper.find(".library-hero-title").text()).toBe("Book Two");
    await fan.trigger("keydown", { key: "End" });
    expect(wrapper.find(".library-hero-title").text()).toBe("Book Three");
    await fan.trigger("keydown", { key: "Home" });
    expect(wrapper.find(".library-hero-title").text()).toBe("Book One");
    wrapper.unmount();
  });

  it("renders semantic button reset pills in ReadingControl and chapter count badge in BookDetailsDialog", async () => {
    const ReadingControl = (await import("./reader/shared/ReadingControl.vue")).default;
    const { READING_SETTINGS } = await import("../lib/reading/schema");
    const sizeSetting = READING_SETTINGS.find((s) => s.key === "readerSize")!;
    const rc = mount(ReadingControl, {
      props: { setting: sizeSetting, mode: "compact" },
      global: { plugins: makePlugins() },
    });
    await flushPromises();
    const valBtn = rc.find("button.rs-value");
    expect(valBtn.exists()).toBe(true);
    expect(valBtn.attributes("type")).toBe("button");
    expect(valBtn.attributes("aria-label")).toContain("Reset");
    rc.unmount();

    const BookDetailsDialog = (await import("./BookDetailsDialog.vue")).default;
    const bd = mount(BookDetailsDialog, {
      props: { bookId: 1 },
      global: { plugins: makePlugins() },
    });
    await flushPromises();
    expect(bd.find(".book-details-badges").text()).toContain("5 chapters");
    bd.unmount();
  });
});
