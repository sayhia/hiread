// Regression tests for the 50-Round Optimization Suite V4 across BookPreviewModal,
// HighlightCard, StudioHeader, and HighlightsBentoStrip.
//
// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createI18n } from "vue-i18n";
import en from "../locales/en.json";
import type { BookDetail, Collection, HighlightWithContext } from "../types";

const TODAY = new Date().toISOString();

const BOOK_DETAIL: BookDetail = {
  id: 31,
  title: "The Art of Doing Science and Engineering",
  author: "Richard W. Hamming",
  language: "en",
  publisher: "Stripe Press",
  format: "epub",
  fileName: "hamming.epub",
  fileSize: 1_500_000,
  collectionId: 5,
  hasCover: false,
  chapterCount: 12,
  charCount: 36_000,
  pageCount: 0,
  addedAt: TODAY,
  lastReadAt: null,
  isFinished: false,
  isFavorite: false,
  percent: 0,
  tags: [{ id: 9, name: "engineering", color: "blue", position: 0, bookCount: 3 }],
  description: "Learning to learn.",
  identifier: null,
  publishedAt: "2020",
  chapters: [
    { index: 0, title: "Orientation", level: 0, href: null, charCount: 3000 },
  ],
  progress: { chapterIndex: 0, chapterRatio: 0, page: 1, percent: 0, updatedAt: "" },
};

const COLLECTIONS: Collection[] = [
  { id: 5, name: "Classics", position: 0, bookCount: 4 },
];

const HIGHLIGHT: HighlightWithContext = {
  id: 51,
  bookId: 31,
  chapterIndex: 0,
  quote: "Luck favors the prepared mind.",
  prefix: "",
  suffix: "",
  textOffset: 0,
  color: "yellow",
  note: "Core principle",
  createdAt: TODAY,
  bookTitle: "The Art of Doing Science and Engineering",
  bookAuthor: "Richard W. Hamming",
  chapterTitle: "Orientation",
};

vi.mock("../api", () => ({
  getBook: vi.fn(async () => BOOK_DETAIL),
  listCollections: vi.fn(async () => COLLECTIONS),
  coverBytes: vi.fn(async () => new Uint8Array()),
  setBookFlag: vi.fn(async () => {}),
  setSetting: vi.fn(async () => {}),
  getSetting: vi.fn(async () => null),
  toggleFullscreen: vi.fn(async () => false),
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

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  document.body.innerHTML = "";
});

describe("50-Round Optimization Suite V4", () => {
  it("supports unread total reading time and clickable shelf & tag navigation in BookPreviewModal", async () => {
    const BookPreviewModal = (await import("./BookPreviewModal.vue")).default;
    const { useUi } = await import("../stores/ui");
    const wrapper = mount(BookPreviewModal, {
      props: { bookId: 31 },
      global: { plugins: makePlugins() },
    });
    await flushPromises();

    // Unread book displays total estimated reading time (36,000 / 300 = 120 min)
    expect(wrapper.find(".preview-chips").text()).toContain("120 MIN");

    // Clicking shelf pill selects that collection
    const ui = useUi();
    await wrapper.find(".preview-pill-btn").trigger("click");
    expect(ui.query).toEqual({ kind: "collection", value: 5 });

    // Clicking tag chip selects that tag
    await wrapper.find(".preview-chip-btn").trigger("click");
    expect(ui.query).toEqual({ kind: "tag", value: 9 });
    wrapper.unmount();
  });

  it("displays chapter title badge on HighlightCard", async () => {
    const HighlightCard = (await import("./HighlightCard.vue")).default;
    const wrapper = mount(HighlightCard, {
      props: { highlight: HIGHLIGHT },
      global: { plugins: makePlugins() },
    });
    await flushPromises();

    const ch = wrapper.find(".hlc-chapter");
    expect(ch.exists()).toBe(true);
    expect(ch.text()).toBe("Orientation");
    wrapper.unmount();
  });

  it("shows shortcut tooltips and omits count badges on notes and stats pills in StudioHeader", async () => {
    const StudioHeader = (await import("./StudioHeader.vue")).default;
    const wrapper = mount(StudioHeader, {
      props: {
        dockCollapsed: false,
        counts: { all: 10, reading: 2, favorite: 3, finished: 4, highlights: 12 },
      },
      global: { plugins: makePlugins() },
    });
    await flushPromises();

    const pills = wrapper.findAll(".studio-nav-pill");
    expect(pills[0].attributes("title")).toContain("1");
    expect(pills[1].attributes("title")).toContain("2");
    expect(pills[2].attributes("title")).toContain("3");
    expect(pills[0].find(".studio-nav-count").exists()).toBe(false);
    expect(pills[1].find(".studio-nav-count").exists()).toBe(false);
    expect(pills[2].find(".studio-nav-count").exists()).toBe(false);
    wrapper.unmount();
  });

  it("navigates directly to Reading Stats from HighlightsBentoStrip", async () => {
    const HighlightsBentoStrip = (await import("./highlights/HighlightsBentoStrip.vue")).default;
    const { useUi } = await import("../stores/ui");
    const wrapper = mount(HighlightsBentoStrip, {
      props: {
        rows: [HIGHLIGHT],
        colorCounts: { yellow: 1, green: 0, blue: 0, pink: 0, purple: 0 },
        colorFilter: null,
      },
      global: { plugins: makePlugins() },
    });
    await flushPromises();

    const link = wrapper.find(".hl-bento-stats-link");
    expect(link.exists()).toBe(true);
    await link.trigger("click");
    expect(useUi().middlePane).toBe("stats");
    wrapper.unmount();
  });
});
