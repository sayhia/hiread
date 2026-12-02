// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import i18n from "../i18n";
import { useUi } from "../stores/ui";
import * as api from "../api";
import ChapterSummary from "./reader/shared/ChapterSummary.vue";
import HighlightReviewList from "./HighlightReviewList.vue";
import StatsPane from "./StatsPane.vue";
import TagPicker from "./TagPicker.vue";
import AppearanceSection from "./settings/AppearanceSection.vue";
import type { Book, HighlightWithContext, Tag } from "../types";

vi.mock("../api", () => ({
  setSetting: vi.fn().mockResolvedValue(undefined),
  refreshTray: vi.fn().mockResolvedValue(undefined),
  aiSummarize: vi.fn(),
  listTags: vi.fn().mockResolvedValue([]),
  getBook: vi.fn().mockResolvedValue({ id: 1, tags: [] }),
  setBookTag: vi.fn().mockResolvedValue(undefined),
  createTag: vi.fn().mockResolvedValue(99),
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
  storageStats: vi.fn().mockResolvedValue({
    dbBytes: 2048,
    resourceBytes: 4096,
    bookCount: 1,
    chapterCount: 10,
  }),
}));

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: 1,
    title: "Deep Work",
    author: "Cal Newport",
    language: "en",
    publisher: null,
    format: "epub",
    fileName: "deep-work.epub",
    fileSize: 256_000,
    hasCover: false,
    collectionId: null,
    pageCount: 0,
    chapterCount: 6,
    charCount: 24000,
    percent: 0.5,
    isFavorite: false,
    isFinished: false,
    addedAt: "2026-11-14T10:00:00Z", // Saturday
    lastReadAt: "2026-11-14T18:00:00Z", // Saturday
    tags: [],
    ...overrides,
  };
}

function makeHighlight(overrides: Partial<HighlightWithContext> = {}): HighlightWithContext {
  const threeDaysAgo = new Date(Date.now() - 3 * 86_400_000).toISOString();
  return {
    id: 10,
    bookId: 1,
    bookTitle: "Deep Work",
    bookAuthor: "Cal Newport",
    chapterIndex: 0,
    chapterTitle: "Rule #1",
    quote: "Clarity about what matters provides clarity about what does not.",
    prefix: "",
    suffix: "",
    textOffset: 0,
    color: "yellow",
    note: "Focus principle",
    createdAt: threeDaysAgo,
    ...overrides,
  };
}

function plugins() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return [i18n, [VueQueryPlugin, { queryClient: qc }]];
}

describe("100-Round V7 Upgrades", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    i18n.global.locale.value = "en";
  });

  it("ChapterSummary supports collapsing and expanding the summary body", async () => {
    const wrapper = mount(ChapterSummary, {
      props: {
        bookId: 1,
        chapterIndex: 0,
        initial: "This chapter argues for deliberate deep focus.",
        onClose: vi.fn(),
        onOpenSettings: vi.fn(),
      },
      global: { plugins: plugins() as any },
    });

    expect(wrapper.find(".ai-body").exists()).toBe(true);
    const toggleBtn = wrapper.find(".chapter-summary-collapse-btn");
    expect(toggleBtn.attributes("aria-expanded")).toBe("true");

    await toggleBtn.trigger("click");
    expect(wrapper.find(".ai-body").exists()).toBe(false);
    expect(toggleBtn.attributes("aria-expanded")).toBe("false");

    await toggleBtn.trigger("click");
    expect(wrapper.find(".ai-body").exists()).toBe(true);
  });

  it("HighlightReviewList tracks reviewed progress and preserves 3 toolbar action buttons", async () => {
    const h1 = makeHighlight({ id: 10 });
    const h2 = makeHighlight({ id: 11, quote: "Second deep insight." });

    const wrapper = mount(HighlightReviewList, {
      props: { allRows: [h1, h2] },
      global: { plugins: plugins() as any },
    });

    expect(wrapper.findAll(".hl-review-actions .list-meta-btn")).toHaveLength(3);
    expect(wrapper.find(".hl-review-progress-pill").exists()).toBe(false);

    const checkBtns = wrapper.findAll(".hl-review-check-btn");
    expect(checkBtns).toHaveLength(2);
    await checkBtns[0].trigger("click");

    expect(wrapper.find(".hl-review-progress-pill").text()).toContain("1/2 reviewed");
    expect(wrapper.findAll(".hl-review-item.reviewed")).toHaveLength(1);
  });

  it("StatsPane renders Day-of-Week Reading Rhythm 7-bar chart with peak day badge", async () => {
    vi.mocked(api.listBooks).mockResolvedValue([makeBook()]);
    vi.mocked(api.libraryCounts).mockResolvedValue({
      all: 1,
      reading: 1,
      favorite: 0,
      finished: 0,
      highlights: 0,
    });

    const wrapper = mount(StatsPane, {
      global: { plugins: plugins() as any },
    });
    await flushPromises();

    expect(wrapper.find(".stats-weekday-card").exists()).toBe(true);
    expect(wrapper.findAll(".stats-weekday-col")).toHaveLength(7);
    expect(wrapper.findAll(".stats-weekday-col.peak").length).toBeGreaterThanOrEqual(1);
  });

  it("TagPicker clears all attached tags in one click", async () => {
    const tags: Tag[] = [
      { id: 1, name: "Systems", color: "blue", position: 0, bookCount: 1 },
      { id: 2, name: "Focus", color: "green", position: 1, bookCount: 1 },
    ];
    vi.mocked(api.listTags).mockResolvedValue(tags);
    vi.mocked(api.getBook).mockResolvedValue({ ...makeBook(), tags } as any);

    const wrapper = mount(TagPicker, {
      props: { bookId: 1, attached: [1, 2], x: 100, y: 100, onClose: vi.fn() },
      global: { plugins: plugins() as any },
    });
    await flushPromises();

    const clearBtn = document.body.querySelector<HTMLButtonElement>(".tag-picker-clear");
    expect(clearBtn).not.toBeNull();
    clearBtn!.click();
    await flushPromises();

    expect(api.setBookTag).toHaveBeenCalledWith(1, 1, false);
    expect(api.setBookTag).toHaveBeenCalledWith(1, 2, false);
    wrapper.unmount();
  });

  it("AppearanceSection applies curated one-click Studio theme presets", async () => {
    const ui = useUi();
    ui.theme = "light";
    ui.accent = "azure";

    const wrapper = mount(AppearanceSection, {
      global: { plugins: plugins() as any },
    });

    const presets = wrapper.findAll(".s-studio-preset-btn");
    expect(presets).toHaveLength(4);

    // Click Midnight Ink (dark + dimmer + indigo)
    await presets[1].trigger("click");
    expect(ui.theme).toBe("dark");
    expect(ui.darkShade).toBe("dimmer");
    expect(ui.accent).toBe("indigo");
  });
});
