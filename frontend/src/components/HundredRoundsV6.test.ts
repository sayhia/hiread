// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import i18n from "../i18n";
import { useUi } from "../stores/ui";
import * as api from "../api";
import PdfControlsBar from "./reader/pdf/PdfControlsBar.vue";
import ShelfShowcase from "./ShelfShowcase.vue";
import StatsPane from "./StatsPane.vue";
import HighlightsPane from "./HighlightsPane.vue";
import type { Book, HighlightWithContext } from "../types";

vi.mock("../api", () => ({
  setSetting: vi.fn().mockResolvedValue(undefined),
  refreshTray: vi.fn().mockResolvedValue(undefined),
  setBookFlag: vi.fn().mockResolvedValue(undefined),
  coverUrl: vi.fn().mockResolvedValue(""),
  listBooks: vi.fn().mockResolvedValue([]),
  listAllHighlights: vi.fn().mockResolvedValue([]),
  searchHighlights: vi.fn().mockResolvedValue([]),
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
    payloadBytes: 4096,
    bookCount: 2,
    chapterCount: 20,
  }),
}));

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: 1,
    title: "Thinking in Systems",
    author: "Donella Meadows",
    language: null,
    publisher: null,
    format: "epub",
    fileName: "systems.epub",
    fileSize: 512_000,
    hasCover: false,
    collectionId: null,
    pageCount: 0,
    chapterCount: 8,
    charCount: 18000,
    percent: 0,
    isFavorite: false,
    isFinished: false,
    addedAt: "2026-10-01T10:00:00Z",
    lastReadAt: "2026-11-10T10:00:00Z",
    tags: [],
    ...overrides,
  };
}

function makeHighlight(overrides: Partial<HighlightWithContext> = {}): HighlightWithContext {
  return {
    id: 101,
    bookId: 1,
    bookTitle: "Thinking in Systems",
    bookAuthor: "Donella Meadows",
    chapterIndex: 0,
    chapterTitle: "Chapter 1",
    quote: "A system is more than the sum of its parts.",
    prefix: "",
    suffix: "",
    textOffset: 0,
    color: "yellow",
    note: "Core leverage point",
    createdAt: "2026-11-12T08:00:00Z",
    ...overrides,
  };
}

function plugins() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return [i18n, [VueQueryPlugin, { queryClient: qc }]];
}

describe("100-Round V6 Upgrades", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    i18n.global.locale.value = "en";
  });

  it("PdfControlsBar shows page completion percentage, emits copy-page, and toggles theme", async () => {
    const ui = useUi();
    ui.theme = "light";
    const wrapper = mount(PdfControlsBar, {
      props: {
        bookId: 7,
        currentPage: 20,
        pageCount: 50,
        zoom: 1,
        cropped: false,
        showPage: true,
        clockText: "",
      },
      global: { plugins: plugins() as any },
    });

    expect(wrapper.find(".pdf-pct-pill").text()).toBe("40%");

    await wrapper.find(".pdf-copy-btn").trigger("click");
    expect(wrapper.emitted("copy-page")).toHaveLength(1);

    await wrapper.find(".pdf-theme-btn").trigger("click");
    expect(ui.theme).toBe("dark");
  });

  it("ShelfShowcase renders unread reading duration, finished badge, and toggles favorite", async () => {
    const unreadBook = makeBook({ id: 10, percent: 0, charCount: 15000, isFinished: true, isFavorite: false });
    const wrapper = mount(ShelfShowcase, {
      props: {
        heroBook: unreadBook,
        fanBooks: [unreadBook],
      },
      global: { plugins: plugins() as any },
    });

    expect(wrapper.find(".library-hero-stats").text()).toContain("50 min");
    expect(wrapper.find(".library-hero-meta-chip.done").exists()).toBe(true);

    await wrapper.find(".library-hero-fav-btn").trigger("click");
    await flushPromises();
    expect(api.setBookFlag).toHaveBeenCalledWith(10, "favorite", true);
    expect(wrapper.emitted("open")).toBeUndefined();
  });

  it("StatsPane displays avg book length and Recently Finished Milestones card", async () => {
    const b1 = makeBook({
      id: 1,
      title: "Finished Old",
      isFinished: true,
      percent: 1,
      charCount: 30000,
      lastReadAt: "2026-10-05T12:00:00Z",
    });
    const b2 = makeBook({
      id: 2,
      title: "Finished New",
      isFinished: true,
      percent: 1,
      charCount: 50000,
      lastReadAt: "2026-11-20T12:00:00Z",
    });
    vi.mocked(api.listBooks).mockResolvedValue([b1, b2]);
    vi.mocked(api.libraryCounts).mockResolvedValue({
      all: 2,
      reading: 0,
      favorite: 0,
      finished: 2,
      highlights: 0,
    });

    const ui = useUi();
    const openSpy = vi.spyOn(ui, "openBook");

    const wrapper = mount(StatsPane, {
      global: { plugins: plugins() as any },
    });
    await flushPromises();

    // Preserve KPI count and header button count invariants
    expect(wrapper.findAll(".stats-kpi-card")).toHaveLength(4);
    expect(wrapper.findAll(".list-meta .list-meta-btn")).toHaveLength(2);

    // Average book volume (40k) shown in Volume Read KPI card
    expect(wrapper.text()).toContain("40k");

    // Recently Finished Milestones sorted newest first
    const rows = wrapper.findAll(".stats-milestone-row");
    expect(rows).toHaveLength(2);
    expect(rows[0].text()).toContain("Finished New");
    expect(rows[1].text()).toContain("Finished Old");

    await rows[0].trigger("click");
    expect(openSpy).toHaveBeenCalledWith(2);
  });

  it("HighlightsPane supports toolbar annotated-only filter and random highlight rediscovery", async () => {
    const h1 = makeHighlight({ id: 201, note: "Important reflection" });
    const h2 = makeHighlight({ id: 202, note: "", quote: "Unannotated highlight" });
    vi.mocked(api.listAllHighlights).mockResolvedValue([h1, h2]);

    const wrapper = mount(HighlightsPane, {
      global: { plugins: plugins() as any },
    });
    await flushPromises();

    const annBtn = wrapper.find(".hl-annotated-btn");
    expect(annBtn.exists()).toBe(true);
    expect(annBtn.find(".hl-btn-badge").text()).toBe("1");

    await annBtn.trigger("click");
    expect(wrapper.findAll(".hl-card")).toHaveLength(1);

    await annBtn.trigger("click");
    expect(wrapper.findAll(".hl-card")).toHaveLength(2);

    await wrapper.find(".hl-random-btn").trigger("click");
    await flushPromises();
    expect(wrapper.findAll(".hl-card.active")).toHaveLength(1);
  });
});
