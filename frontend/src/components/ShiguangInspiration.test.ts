// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import i18n from "../i18n";
import * as api from "../api";
import QuoteCardModal from "./QuoteCardModal.vue";
import MonthlyCardModal from "./MonthlyCardModal.vue";
import StatsPane from "./StatsPane.vue";
import BookPreviewModal from "./BookPreviewModal.vue";
import type { Book, BookDetail, HighlightWithContext } from "../types";

vi.mock("../api", () => ({
  setSetting: vi.fn().mockResolvedValue(undefined),
  refreshTray: vi.fn().mockResolvedValue(undefined),
  coverUrl: vi.fn().mockResolvedValue(""),
  coverBytes: vi.fn().mockResolvedValue(new Uint8Array()),
  getBook: vi.fn(),
  setBookFlag: vi.fn().mockResolvedValue(undefined),
  listBooks: vi.fn().mockResolvedValue([]),
  listAllHighlights: vi.fn().mockResolvedValue([]),
  libraryCounts: vi.fn().mockResolvedValue({
    all: 0,
    reading: 0,
    favorite: 0,
    finished: 0,
    highlights: 0,
  }),
  listCollections: vi.fn().mockResolvedValue([]),
  listTags: vi.fn().mockResolvedValue([]),
  storageStats: vi.fn().mockResolvedValue({
    dbBytes: 2048,
    resourceBytes: 4096,
    bookCount: 1,
    chapterCount: 5,
  }),
}));

const TODAY = new Date().toISOString();

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: 1,
    title: "Renjian Cihua",
    author: "Wang Guowei",
    language: "zh",
    publisher: null,
    format: "epub",
    fileName: "cihua.epub",
    fileSize: 120_000,
    hasCover: false,
    collectionId: null,
    pageCount: 0,
    chapterCount: 3,
    charCount: 18000,
    percent: 0.4,
    isFavorite: false,
    isFinished: false,
    addedAt: TODAY,
    lastReadAt: TODAY,
    tags: [],
    ...overrides,
  };
}

function makeBookDetail(overrides: Partial<BookDetail> = {}): BookDetail {
  return {
    ...makeBook(),
    description: "Classic literary criticism.",
    identifier: null,
    publishedAt: "1908",
    chapters: [{ index: 0, title: "Chapter 1", level: 0, href: null, charCount: 3000 }],
    progress: { chapterIndex: 0, chapterRatio: 0, page: 1, percent: 0.4, updatedAt: TODAY },
    ...overrides,
  };
}

function makeHighlight(overrides: Partial<HighlightWithContext> = {}): HighlightWithContext {
  return {
    id: 1,
    bookId: 1,
    bookTitle: "Renjian Cihua",
    bookAuthor: "Wang Guowei",
    chapterIndex: 0,
    chapterTitle: "Chapter 1",
    quote: "Submarines of the night only sail in dreams.",
    prefix: "",
    suffix: "",
    textOffset: 0,
    color: "yellow",
    note: "Poetic opening",
    createdAt: TODAY,
    ...overrides,
  };
}

function plugins() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return [i18n, [VueQueryPlugin, { queryClient: qc }]];
}

describe("Shiguang Reader Inspired Upgrades (V9)", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    vi.clearAllMocks();
    document.body.innerHTML = "";
    i18n.global.locale.value = "en";
  });

  it("QuoteCardModal switches themes and toggles note visibility", async () => {
    const wrapper = mount(QuoteCardModal, {
      props: {
        quote: "Submarines of the night only sail in dreams.",
        note: "Poetic opening",
        bookTitle: "Night Submarine",
        chapterTitle: "Chapter 1",
      },
      global: { plugins: plugins() as any },
    });

    const preview = document.body.querySelector<HTMLElement>(".qc-canvas-preview")!;
    expect(preview.dataset.cardTheme).toBe("paper");
    expect(document.body.querySelector(".qc-quote-note")).not.toBeNull();

    const themeBtns = document.body.querySelectorAll<HTMLButtonElement>(".qc-theme-btn");
    expect(themeBtns).toHaveLength(5);
    themeBtns[4].click(); // forest
    await flushPromises();
    expect(preview.dataset.cardTheme).toBe("forest");

    const checkbox = document.body.querySelector<HTMLInputElement>(".qc-note-toggle input")!;
    checkbox.click();
    await flushPromises();
    expect(document.body.querySelector(".qc-quote-note")).toBeNull();
    wrapper.unmount();
  });

  it("MonthlyCardModal browses months and renders current month stats", async () => {
    const wrapper = mount(MonthlyCardModal, {
      props: {
        books: [makeBook()],
        highlights: [makeHighlight()],
      },
      global: { plugins: plugins() as any },
    });

    const label = document.body.querySelector<HTMLElement>(".mc-nav-label")!;
    const initialText = label.textContent;
    expect(document.body.querySelector(".mc-quote")?.textContent).toContain("Submarines");

    document.body.querySelector<HTMLButtonElement>(".mc-prev-btn")!.click();
    await flushPromises();
    expect(label.textContent).not.toBe(initialText);
    expect(document.body.querySelector(".mc-reset-btn")).not.toBeNull();
    wrapper.unmount();
  });

  it("StatsPane displays Reading Achievements, literary motto, and opens MonthlyCardModal", async () => {
    vi.mocked(api.listBooks).mockResolvedValue([makeBook()]);
    vi.mocked(api.listAllHighlights).mockResolvedValue([makeHighlight()]);
    vi.mocked(api.libraryCounts).mockResolvedValue({
      all: 1,
      reading: 1,
      favorite: 0,
      finished: 0,
      highlights: 1,
    });

    const wrapper = mount(StatsPane, {
      global: { plugins: plugins() as any },
    });
    await flushPromises();

    // Preserve KPI and header invariants
    expect(wrapper.findAll(".stats-kpi-card")).toHaveLength(4);
    expect(wrapper.findAll(".list-meta .list-meta-btn")).toHaveLength(2);

    // Achievements + motto present
    expect(wrapper.find(".stats-achievements-card").exists()).toBe(true);
    expect(wrapper.findAll(".stats-ach-badge.unlocked").length).toBeGreaterThanOrEqual(1);
    expect(wrapper.find(".stats-goal-motto").exists()).toBe(true);

    // Open Monthly Card modal
    await wrapper.find(".stats-monthly-btn").trigger("click");
    await flushPromises();
    expect(document.body.querySelector(".monthly-card-modal")).not.toBeNull();
    wrapper.unmount();
  });

  it("BookPreviewModal persists 5-star rating and short review locally", async () => {
    vi.mocked(api.getBook).mockResolvedValue(makeBookDetail({ id: 77 }));

    const wrapper = mount(BookPreviewModal, {
      props: { bookId: 77 },
      global: { plugins: plugins() as any },
    });
    await flushPromises();

    const stars = wrapper.findAll(".preview-star-btn");
    expect(stars).toHaveLength(5);
    await stars[3].trigger("click"); // 4 stars

    const textarea = wrapper.find(".preview-review-input");
    await textarea.setValue("Quiet, luminous prose.");
    await wrapper.find(".preview-review-save").trigger("click");

    const saved = JSON.parse(localStorage.getItem("hiread.bookReview.77") || "{}");
    expect(saved.rating).toBe(4);
    expect(saved.text).toBe("Quiet, luminous prose.");
    wrapper.unmount();
  });
});
