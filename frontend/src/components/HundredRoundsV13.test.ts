// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import i18n from "../i18n";
import * as api from "../api";
import TocPane from "./reader/shared/TocPane.vue";
import AIAssistant from "./AIAssistant.vue";
import BookDetailsDialog from "./BookDetailsDialog.vue";
import StatsPane from "./StatsPane.vue";
import type { Book, BookDetail, HighlightWithContext } from "../types";

vi.mock("../api", () => ({
  listBookmarks: vi.fn().mockResolvedValue([]),
  listBookHighlights: vi.fn().mockResolvedValue([]),
  getSetting: vi.fn().mockResolvedValue(null),
  setSetting: vi.fn().mockResolvedValue(undefined),
  refreshTray: vi.fn().mockResolvedValue(undefined),
  getBook: vi.fn(),
  listCollections: vi.fn().mockResolvedValue([]),
  listTags: vi.fn().mockResolvedValue([]),
  listBooks: vi.fn().mockResolvedValue([]),
  listAllHighlights: vi.fn().mockResolvedValue([]),
  libraryCounts: vi.fn().mockResolvedValue({ all: 0, reading: 0, finished: 0, favorite: 0, highlights: 0 }),
  storageStats: vi.fn().mockResolvedValue({ dbBytes: 1024, bookCount: 0, chapterCount: 0 }),
  bookCover: vi.fn().mockResolvedValue(""),
  aiAsk: vi.fn(),
  aiChat: vi.fn(),
}));

function plugins() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return [i18n, [VueQueryPlugin, { queryClient: qc }]];
}

describe("100-Round Optimization Suite (V13)", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    vi.clearAllMocks();
    document.body.innerHTML = "";
    i18n.global.locale.value = "en";
  });

  it("TocPane filters book notes by highlight color and annotated-only toggle", async () => {
    const notes: HighlightWithContext[] = [
      {
        id: 1,
        bookId: 5,
        bookTitle: "Book",
        bookAuthor: "Author",
        chapterIndex: 0,
        chapterTitle: "Ch 1",
        quote: "Yellow quote with note",
        prefix: "",
        suffix: "",
        textOffset: 0,
        color: "yellow",
        note: "Important thought",
        createdAt: "2026-11-01T00:00:00Z",
      },
      {
        id: 2,
        bookId: 5,
        bookTitle: "Book",
        bookAuthor: "Author",
        chapterIndex: 0,
        chapterTitle: "Ch 1",
        quote: "Blue quote without note",
        prefix: "",
        suffix: "",
        textOffset: 10,
        color: "blue",
        note: "",
        createdAt: "2026-11-02T00:00:00Z",
      },
    ];
    vi.mocked(api.listBookHighlights).mockResolvedValue(notes);

    const wrapper = mount(TocPane, {
      props: {
        chapters: [{ index: 0, title: "Ch 1", charCount: 3000, href: "c1", level: 0 }],
        current: 0,
        bookId: 5,
        sections: [],
        activeSection: -1,
      },
      global: { plugins: plugins() as any },
    });
    await flushPromises();

    // Switch to Notes tab
    const tabs = wrapper.findAll('[role="tab"]');
    await tabs[2].trigger("click");
    await flushPromises();

    expect(wrapper.findAll(".toc-note")).toHaveLength(2);

    // Filter annotated only
    await wrapper.find(".toc-notes-ann-btn").trigger("click");
    expect(wrapper.findAll(".toc-note")).toHaveLength(1);
    expect(wrapper.find(".toc-note").text()).toContain("Yellow quote");

    // Toggle off annotated, filter blue dot (index 2)
    await wrapper.find(".toc-notes-ann-btn").trigger("click");
    const dots = wrapper.findAll(".toc-note-dot");
    await dots[2].trigger("click");
    expect(wrapper.findAll(".toc-note")).toHaveLength(1);
    expect(wrapper.find(".toc-note").text()).toContain("Blue quote");
    wrapper.unmount();
  });

  it("AIAssistant exposes 5 study prompt templates in Ask mode", async () => {
    const wrapper = mount(AIAssistant, {
      props: { initialMode: "ask", bookId: 1 },
      global: { plugins: plugins() as any },
    });
    await flushPromises();

    const pills = document.body.querySelectorAll(".ai-template-pill");
    expect(pills).toHaveLength(5);
    expect(Array.from(pills).map((el) => el.textContent?.trim())).toEqual(
      expect.arrayContaining(["Concept Map", "Critical Lens"]),
    );
    wrapper.unmount();
  });

  it("BookDetailsDialog copies a valid BibTeX citation", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    vi.mocked(api.getBook).mockResolvedValue({
      id: 12,
      title: "Thinking in Systems",
      author: "Donella Meadows",
      publisher: "Chelsea Green",
      publishedAt: "2008",
      format: "epub",
      fileName: "systems.epub",
      fileSize: 512000,
      hasCover: false,
      percent: 0.5,
      charCount: 40000,
      chapterCount: 7,
      pageCount: 0,
      isFavorite: false,
      isFinished: false,
      addedAt: "2026-10-01T00:00:00Z",
      collectionId: null,
      description: "",
      identifier: "",
      language: "en",
      lastReadAt: null,
      progress: null,
      chapters: [],
      tags: [],
    } as unknown as BookDetail);

    const wrapper = mount(BookDetailsDialog, {
      props: { bookId: 12 },
      global: { plugins: plugins() as any },
    });
    await flushPromises();

    await wrapper.find(".book-details-bib-btn").trigger("click");
    await flushPromises();

    expect(writeText).toHaveBeenCalledTimes(1);
    const copied = writeText.mock.calls[0][0] as string;
    expect(copied).toContain("@book{donellameado2008_12");
    expect(copied).toContain("title = {Thinking in Systems}");
    expect(copied).toContain("publisher = {Chelsea Green}");
    wrapper.unmount();
  });

  it("StatsPane computes and renders the dynamic Reading Archetype insight card", async () => {
    const books = [
      { id: 1, title: "Book A", author: "Author A", format: "epub", percent: 1, isFinished: true, isFavorite: true, charCount: 30000, addedAt: "2026-11-01T00:00:00Z", lastReadAt: "2026-11-10T00:00:00Z" },
      { id: 2, title: "Book B", author: "Author B", format: "epub", percent: 1, isFinished: true, isFavorite: false, charCount: 30000, addedAt: "2026-11-02T00:00:00Z", lastReadAt: "2026-11-12T00:00:00Z" },
    ] as unknown as Book[];
    vi.mocked(api.listBooks).mockResolvedValue(books);
    vi.mocked(api.libraryCounts).mockResolvedValue({ all: 2, reading: 0, finished: 2, favorite: 1, highlights: 0 });

    const wrapper = mount(StatsPane, {
      global: { plugins: plugins() as any },
    });
    await flushPromises();

    expect(wrapper.find(".stats-persona-card").exists()).toBe(true);
    expect(wrapper.find(".stats-persona-title").text()).toBe("Dedicated Finisher");
    wrapper.unmount();
  });
});
