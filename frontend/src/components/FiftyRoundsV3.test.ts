// Regression tests for the 50-Round Optimization Suite V3 across ReaderStatus,
// TextReaderToolbar, BookCard, HighlightPopover, and StatsPane JSON snapshot.
//
// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createI18n } from "vue-i18n";
import en from "../locales/en.json";
import type { Book, HighlightWithContext } from "../types";

const TODAY = new Date().toISOString();

const UNREAD_BOOK: Book = {
  id: 10,
  title: "Deep Work",
  author: "Cal Newport",
  language: "en",
  publisher: "Grand Central",
  format: "epub",
  fileName: "deep-work.epub",
  fileSize: 900_000,
  collectionId: null,
  hasCover: false,
  chapterCount: 8,
  charCount: 30_000,
  pageCount: 0,
  addedAt: TODAY,
  lastReadAt: null,
  isFinished: false,
  isFavorite: false,
  percent: 0,
  tags: [],
};

const FINISHED_BOOK: Book = {
  ...UNREAD_BOOK,
  id: 11,
  title: "Atomic Habits",
  author: "James Clear",
  isFinished: true,
  percent: 1,
  lastReadAt: TODAY,
};

const HIGHLIGHTS: HighlightWithContext[] = [
  {
    id: 21,
    bookId: 11,
    chapterIndex: 0,
    quote: "You do not rise to the level of your goals.",
    prefix: "",
    suffix: "",
    textOffset: 0,
    color: "yellow",
    note: "",
    createdAt: TODAY,
    bookTitle: "Atomic Habits",
    bookAuthor: "James Clear",
    chapterTitle: "Introduction",
  },
];

vi.mock("../api", () => ({
  listBooks: vi.fn(async () => [UNREAD_BOOK, FINISHED_BOOK]),
  listAllHighlights: vi.fn(async () => HIGHLIGHTS),
  libraryCounts: vi.fn(async () => ({
    all: 2,
    reading: 0,
    favorite: 0,
    finished: 1,
    highlights: 1,
  })),
  listCollections: vi.fn(async () => []),
  listTags: vi.fn(async () => []),
  storageStats: vi.fn(async () => ({ dbBytes: 512_000, bookCount: 2, chapterCount: 16 })),
  coverBytes: vi.fn(async () => new Uint8Array()),
  setSetting: vi.fn(async () => {}),
  getSetting: vi.fn(async () => null),
  toggleFullscreen: vi.fn(async () => false),
  updateHighlightNote: vi.fn(async () => {}),
  setHighlightColor: vi.fn(async () => {}),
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

afterEach(() => {
  vi.useRealTimers();
});

describe("50-Round Optimization Suite V3", () => {
  it("shows scrolled whole-book progress and live reading session timer in ReaderStatus", async () => {
    vi.useFakeTimers();
    const ReaderStatus = (await import("./reader/text/ReaderStatus.vue")).default;
    const { useUi } = await import("../stores/ui");
    const plugins = makePlugins();
    const ui = useUi();
    ui.setReading("readerShowPage", true);
    ui.setReading("readerShowLeft", true);

    const wrapper = mount(ReaderStatus, {
      props: {
        ratio: 0.25,
        bookPercent: 0.42,
        minutesLeft: 8,
        visible: true,
      },
      global: { plugins },
    });

    expect(wrapper.text()).toContain("Book 42%");
    expect(wrapper.find(".reader-status-session").exists()).toBe(false);

    vi.advanceTimersByTime(60_000);
    await flushPromises();
    expect(wrapper.find(".reader-status-session").text()).toContain("Session 1m");
    wrapper.unmount();
  });

  it("exposes Copy chapter text and theme toggle inside TextReaderToolbar More menu", async () => {
    const TextReaderToolbar = (await import("./reader/text/TextReaderToolbar.vue")).default;
    const { useUi } = await import("../stores/ui");
    const onCopyChapter = vi.fn();
    const wrapper = mount(TextReaderToolbar, {
      props: {
        bookId: 10,
        bookTitle: "Deep Work",
        chapterTitle: "Rule #1",
        bookPercent: 0.2,
        scrolled: false,
        chromeVisible: true,
        tocOpen: false,
        typeOpen: false,
        summaryOpen: false,
        moreOpen: true,
        transOpen: false,
        transView: "original",
        targetLang: "zh",
        engine: "google",
        translating: false,
        hasTranslation: false,
        jobDone: 0,
        jobTotal: 0,
        isFavorite: false,
        isFinished: false,
        speechSupported: false,
        speechSpeaking: false,
        speechPaused: false,
        autoScrolling: false,
        onToggleToc: () => {},
        onToggleType: () => {},
        onToggleSummary: () => {},
        onToggleMore: () => {},
        onCloseMore: () => {},
        onAddBookmark: () => {},
        onToggleTranslation: () => {},
        onToggleTransOpen: () => {},
        onPickView: () => {},
        onPickLang: () => {},
        onPickEngine: () => {},
        onCloseTrans: () => {},
        onFavorite: () => {},
        onFinish: () => {},
        onToggleSpeech: () => {},
        onStopSpeech: () => {},
        onToggleAuto: () => {},
        onCloseType: () => {},
        onCopyChapter,
        onOpenSettings: () => {},
      },
      global: { plugins: makePlugins() },
    });
    await flushPromises();

    const copyItem = wrapper.find(".tb-copy-chapter-item");
    expect(copyItem.exists()).toBe(true);
    await copyItem.trigger("click");
    expect(onCopyChapter).toHaveBeenCalledTimes(1);

    const ui = useUi();
    expect(ui.resolvedTheme).toBe("light");
    const themeItem = wrapper.findAll('[role="menuitem"]').find((b) =>
      b.text().includes("Toggle dark / light theme"),
    );
    expect(themeItem).toBeDefined();
    await themeItem!.trigger("click");
    expect(ui.resolvedTheme).toBe("dark");
    wrapper.unmount();
  });

  it("displays total estimated minutes on unread BookCard and Finished badge on finished BookCard", async () => {
    const BookCard = (await import("./BookCard.vue")).default;

    const unreadWrapper = mount(BookCard, {
      props: { book: UNREAD_BOOK },
      global: { plugins: makePlugins() },
    });
    await flushPromises();
    expect(unreadWrapper.find(".book-meta").text()).toContain("100 min");
    unreadWrapper.unmount();

    const finishedWrapper = mount(BookCard, {
      props: { book: FINISHED_BOOK },
      global: { plugins: makePlugins() },
    });
    await flushPromises();
    expect(finishedWrapper.find(".book-meta-done").text()).toContain("Finished");
    expect(finishedWrapper.find(".book-row-pct.done").text()).toContain("Finished");
    finishedWrapper.unmount();
  });

  it("inserts structured reflection starters into HighlightPopover note field", async () => {
    const HighlightPopover = (await import("./HighlightPopover.vue")).default;
    const wrapper = mount(HighlightPopover, {
      props: {
        pending: { quote: "Focus is the new IQ." },
        x: 100,
        y: 100,
        onClose: () => {},
      },
      global: { plugins: makePlugins() },
      attachTo: document.body,
    });
    await flushPromises();

    const starters = document.body.querySelectorAll<HTMLButtonElement>(".hl-starter-chip");
    expect(starters).toHaveLength(3);
    starters[0].click();
    await flushPromises();

    const ta = document.body.querySelector<HTMLTextAreaElement>(".hl-note-input");
    expect(ta?.value).toBe("Key insight: ");
    wrapper.unmount();
  });

  it("exports structured JSON reading stats snapshot from StatsPane", async () => {
    const writeText = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

    const StatsPane = (await import("./StatsPane.vue")).default;
    const wrapper = mount(StatsPane, { global: { plugins: makePlugins() } });
    await flushPromises();

    const jsonBtn = wrapper.find(".stats-json-btn");
    expect(jsonBtn.exists()).toBe(true);
    await jsonBtn.trigger("click");
    await flushPromises();

    expect(writeText).toHaveBeenCalledTimes(1);
    const parsed = JSON.parse(writeText.mock.calls[0][0]);
    expect(parsed.summary.totalBooks).toBe(2);
    expect(parsed.summary.finished).toBe(1);
    expect(parsed.annualGoal.target).toBe(12);
    wrapper.unmount();
  });
});
