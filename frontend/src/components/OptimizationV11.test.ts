// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import i18n from "../i18n";
import { useUi } from "../stores/ui";
import * as api from "../api";
import ReaderStatus from "./reader/text/ReaderStatus.vue";
import BookPreviewModal from "./BookPreviewModal.vue";
import type { BookDetail, HighlightWithContext } from "../types";

vi.mock("../api", () => ({
  getBook: vi.fn(),
  listCollections: vi.fn().mockResolvedValue([]),
  listBookHighlights: vi.fn().mockResolvedValue([]),
  bookCover: vi.fn().mockResolvedValue(""),
  setBookFlag: vi.fn().mockResolvedValue(undefined),
  setSetting: vi.fn().mockResolvedValue(undefined),
}));

function plugins() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return [i18n, [VueQueryPlugin, { queryClient: qc }]];
}

describe("V11 Optimization Suite", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    vi.clearAllMocks();
    i18n.global.locale.value = "en";
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("ReaderStatus runs, pauses, and resets the focus reading timer", async () => {
    vi.useFakeTimers();
    const wrapper = mount(ReaderStatus, {
      props: {
        ratio: 0.4,
        minutesLeft: 12,
        visible: true,
      },
      global: { plugins: plugins() as any },
    });

    await wrapper.find(".reader-focus-trigger").trigger("click");
    const presets = wrapper.findAll(".reader-focus-preset");
    expect(presets).toHaveLength(3);

    // Start 15m focus session
    await presets[0].trigger("click");
    expect(wrapper.find(".reader-focus-time").text()).toBe("15:00");

    vi.advanceTimersByTime(3_000);
    await wrapper.vm.$nextTick();
    expect(wrapper.find(".reader-focus-time").text()).toBe("14:57");

    // Pause
    await wrapper.find(".reader-focus-toggle").trigger("click");
    expect(wrapper.find(".reader-focus-pill").classes()).toContain("paused");
    vi.advanceTimersByTime(2_000);
    await wrapper.vm.$nextTick();
    expect(wrapper.find(".reader-focus-time").text()).toBe("14:57");

    // Reset
    await wrapper.find(".reader-focus-reset").trigger("click");
    expect(wrapper.find(".reader-focus-trigger").exists()).toBe(true);
    wrapper.unmount();
  });

  it("BookPreviewModal displays saved book highlights and jumps to the highlight on click", async () => {
    const ui = useUi();
    const book = {
      id: 7,
      title: "The Art of Slow Reading",
      author: "Thomas Newkirk",
      format: "epub",
      fileName: "slow.epub",
      fileSize: 204800,
      hasCover: false,
      percent: 0.25,
      charCount: 30000,
      chapterCount: 2,
      pageCount: 0,
      isFavorite: false,
      isFinished: false,
      addedAt: "2026-10-01T00:00:00Z",
      description: "",
      identifier: "",
      publishedAt: "",
      publisher: "",
      language: "en",
      lastReadAt: null,
      progress: null,
      collectionId: null,
      chapters: [
        { index: 0, title: "Chapter 1", charCount: 15000, href: "ch1.xhtml", level: 0 },
        { index: 1, title: "Chapter 2", charCount: 15000, href: "ch2.xhtml", level: 0 },
      ],
      tags: [],
    } as unknown as BookDetail;
    const highlights: HighlightWithContext[] = [
      {
        id: 99,
        bookId: 7,
        bookTitle: book.title,
        bookAuthor: book.author,
        chapterIndex: 1,
        chapterTitle: "Chapter 2",
        quote: "Attention is the rarest and purest form of generosity.",
        prefix: "",
        suffix: "",
        textOffset: 10,
        color: "blue",
        note: "Worth revisiting",
        createdAt: "2026-10-02T00:00:00Z",
      },
    ];
    vi.mocked(api.getBook).mockResolvedValue(book);
    vi.mocked(api.listBookHighlights).mockResolvedValue(highlights);

    const wrapper = mount(BookPreviewModal, {
      props: { bookId: 7 },
      global: { plugins: plugins() as any },
    });
    await flushPromises();

    const hlItems = wrapper.findAll(".preview-hl-item");
    expect(hlItems).toHaveLength(1);
    expect(hlItems[0].text()).toContain("Attention is the rarest");
    expect(hlItems[0].text()).toContain("Worth revisiting");

    await hlItems[0].trigger("click");
    expect(ui.selectedBookId).toBe(7);
    expect(ui.pendingHighlightId).toBe(99);
    wrapper.unmount();
  });
});
