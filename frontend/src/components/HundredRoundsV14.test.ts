// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import i18n from "../i18n";
import QuoteCardModal from "./QuoteCardModal.vue";
import HighlightPopover from "./HighlightPopover.vue";
import MonthlyCardModal from "./MonthlyCardModal.vue";
import type { Book, Highlight, HighlightWithContext } from "../types";

vi.mock("../api", () => ({
  setSetting: vi.fn().mockResolvedValue(undefined),
  refreshTray: vi.fn().mockResolvedValue(undefined),
  setHighlightColor: vi.fn().mockResolvedValue(undefined),
  updateHighlightNote: vi.fn().mockResolvedValue(undefined),
}));

function plugins() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return [i18n, [VueQueryPlugin, { queryClient: qc }]];
}

describe("100-Round Optimization Suite (V14)", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    vi.clearAllMocks();
    document.body.innerHTML = "";
    i18n.global.locale.value = "en";
  });

  it("QuoteCardModal switches aspect ratios (3:4 / 1:1 / 4:3) and alignment (center / left)", async () => {
    const wrapper = mount(QuoteCardModal, {
      props: {
        quote: "Simplicity is the ultimate sophistication.",
        note: "Design principle",
        bookTitle: "Design Essays",
        chapterTitle: "Chapter 1",
      },
      global: { plugins: plugins() as any },
    });
    await flushPromises();

    const preview = document.body.querySelector<HTMLElement>(".qc-canvas-preview")!;
    expect(preview.dataset.cardRatio).toBe("portrait");
    expect(preview.dataset.cardAlign).toBe("center");

    const ratioBtns = document.body.querySelectorAll<HTMLButtonElement>(".qc-ratio-btn");
    expect(ratioBtns).toHaveLength(3);
    ratioBtns[2].click(); // wide 4:3
    await flushPromises();
    expect(preview.dataset.cardRatio).toBe("wide");

    const alignBtns = document.body.querySelectorAll<HTMLButtonElement>(".qc-align-btn");
    expect(alignBtns).toHaveLength(2);
    alignBtns[1].click(); // editorial left
    await flushPromises();
    expect(preview.dataset.cardAlign).toBe("left");
    wrapper.unmount();
  });

  it("HighlightPopover opens QuoteCardModal directly from the in-reader popover", async () => {
    const hl: Highlight = {
      id: 88,
      bookId: 1,
      chapterIndex: 0,
      quote: "We read to know we are not alone.",
      prefix: "",
      suffix: "",
      textOffset: 0,
      color: "yellow",
      note: "Classic line",
      createdAt: new Date().toISOString(),
    };

    const wrapper = mount(HighlightPopover, {
      props: { hl, x: 120, y: 120, onClose: vi.fn() },
      global: { plugins: plugins() as any },
    });
    await flushPromises();

    const cardBtn = document.body.querySelector<HTMLButtonElement>(".hl-card-btn");
    expect(cardBtn).not.toBeNull();
    cardBtn!.click();
    await flushPromises();

    expect(document.body.querySelector(".quote-card-modal")).not.toBeNull();
    expect(document.body.querySelector(".qc-quote-text")?.textContent).toContain("We read to know");
    wrapper.unmount();
  });

  it("MonthlyCardModal cycles through multiple featured quotes in the same month", async () => {
    const nowIso = new Date().toISOString();
    const books = [
      { id: 1, title: "Deep Work", author: "Cal Newport", format: "epub", percent: 0.8, isFinished: false, isFavorite: true, charCount: 40000, addedAt: nowIso, lastReadAt: nowIso },
    ] as unknown as Book[];
    const highlights: HighlightWithContext[] = [
      { id: 1, bookId: 1, bookTitle: "Deep Work", bookAuthor: "Cal Newport", chapterIndex: 0, chapterTitle: "Ch 1", quote: "First monthly quote.", prefix: "", suffix: "", textOffset: 0, color: "yellow", note: "", createdAt: nowIso },
      { id: 2, bookId: 1, bookTitle: "Deep Work", bookAuthor: "Cal Newport", chapterIndex: 1, chapterTitle: "Ch 2", quote: "Second monthly quote.", prefix: "", suffix: "", textOffset: 0, color: "blue", note: "", createdAt: nowIso },
    ];

    const wrapper = mount(MonthlyCardModal, {
      props: { books, highlights },
      global: { plugins: plugins() as any },
    });
    await flushPromises();

    expect(document.body.querySelector(".mc-quote p")?.textContent).toContain("First monthly quote.");
    const nextBtn = document.body.querySelector<HTMLButtonElement>(".mc-quote-next");
    expect(nextBtn).not.toBeNull();
    nextBtn!.click();
    await flushPromises();

    expect(document.body.querySelector(".mc-quote p")?.textContent).toContain("Second monthly quote.");
    wrapper.unmount();
  });
});
