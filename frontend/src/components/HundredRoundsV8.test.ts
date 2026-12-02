// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import i18n from "../i18n";
import { useUi } from "../stores/ui";
import * as api from "../api";
import TocPane from "./reader/shared/TocPane.vue";
import AIAssistant from "./AIAssistant.vue";
import StatsPane from "./StatsPane.vue";
import CommandPalette from "./CommandPalette.vue";
import type { Book, Bookmark, Chapter } from "../types";

vi.mock("../api", () => ({
  setSetting: vi.fn().mockResolvedValue(undefined),
  getSetting: vi.fn().mockResolvedValue(null),
  refreshTray: vi.fn().mockResolvedValue(undefined),
  listBookmarks: vi.fn().mockResolvedValue([]),
  listBookHighlights: vi.fn().mockResolvedValue([]),
  deleteBookmark: vi.fn().mockResolvedValue(undefined),
  exportSelectionMarkdown: vi.fn().mockResolvedValue(""),
  searchLibrary: vi.fn().mockResolvedValue([]),
  aiAsk: vi.fn(() => {
    const p = Promise.resolve() as Promise<void> & { cancel: () => void };
    p.cancel = vi.fn();
    return p;
  }),
  aiChat: vi.fn(() => {
    const p = Promise.resolve() as Promise<void> & { cancel: () => void };
    p.cancel = vi.fn();
    return p;
  }),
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
    bookCount: 2,
    chapterCount: 20,
  }),
}));

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: 1,
    title: "The Art of Systems",
    author: "Author A",
    language: "en",
    publisher: null,
    format: "epub",
    fileName: "systems.epub",
    fileSize: 512_000,
    hasCover: false,
    collectionId: null,
    pageCount: 0,
    chapterCount: 10,
    charCount: 90000,
    percent: 0.4,
    isFavorite: false,
    isFinished: false,
    addedAt: "2026-10-01T10:00:00Z",
    lastReadAt: "2026-11-10T10:00:00Z",
    tags: [],
    ...overrides,
  };
}

function plugins() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return [i18n, [VueQueryPlugin, { queryClient: qc }]];
}

describe("100-Round V8 Upgrades", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    i18n.global.locale.value = "en";
  });

  it("TocPane filters long chapter lists by title and copies bookmarks as Markdown", async () => {
    const chapters: Chapter[] = Array.from({ length: 10 }, (_, i) => ({
      index: i,
      title: i === 4 ? "Leverage Points" : `Chapter ${i + 1}`,
      level: 0,
      href: null,
      charCount: 3000,
    }));
    const marks: Bookmark[] = [
      { id: 1, bookId: 1, chapterIndex: 4, chapterRatio: 0.2, page: null, label: "Key quote spot", createdAt: "2026-11-10T10:00:00Z" },
    ];
    vi.mocked(api.listBookmarks).mockResolvedValue(marks);

    const writeText = vi.fn(async (_text: string) => {});
    Object.assign(navigator, { clipboard: { writeText } });

    const wrapper = mount(TocPane, {
      props: {
        chapters,
        current: 0,
        bookId: 1,
        sections: [],
        activeSection: -1,
      },
      global: { plugins: plugins() as any },
    });
    await flushPromises();

    // Filter chapters by title
    const filterInput = wrapper.find(".toc-chapter-filter input");
    expect(filterInput.exists()).toBe(true);
    await filterInput.setValue("Leverage");
    expect(wrapper.findAll(".toc-item")).toHaveLength(1);
    expect(wrapper.find(".toc-item-title").text()).toBe("Leverage Points");

    // Switch to Bookmarks tab and copy bookmarks
    const tabs = wrapper.findAll('[role="tab"]');
    await tabs[1].trigger("click");
    await flushPromises();

    const copyMarksBtn = wrapper.find(".toc-copy-marks-btn");
    expect(copyMarksBtn.exists()).toBe(true);
    await copyMarksBtn.trigger("click");
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0][0]).toContain("Key quote spot");
  });

  it("AIAssistant toggles Ask scope between current book and whole library", async () => {
    const wrapper = mount(AIAssistant, {
      props: {
        initialMode: "ask",
        bookId: 42,
      },
      global: { plugins: plugins() as any },
    });
    await flushPromises();

    const scopeBtn = document.body.querySelector<HTMLButtonElement>(".ai-asst-scope-btn");
    expect(scopeBtn).not.toBeNull();
    expect(scopeBtn!.dataset.scope).toBe("book");

    scopeBtn!.click();
    await flushPromises();
    expect(scopeBtn!.dataset.scope).toBe("library");

    wrapper.unmount();
  });

  it("StatsPane displays monthly goal pace and Longest Books leaderboard", async () => {
    const shortBook = makeBook({ id: 1, title: "Short Essay", charCount: 6000 });
    const longBook = makeBook({ id: 2, title: "Epic Tome", charCount: 180000 });
    vi.mocked(api.listBooks).mockResolvedValue([shortBook, longBook]);
    vi.mocked(api.libraryCounts).mockResolvedValue({
      all: 2,
      reading: 2,
      favorite: 0,
      finished: 0,
      highlights: 0,
    });

    const wrapper = mount(StatsPane, {
      global: { plugins: plugins() as any },
    });
    await flushPromises();

    expect(wrapper.find(".stats-goal-rem").text()).toContain("/mo");

    const longestCard = wrapper.find(".stats-longest-card");
    expect(longestCard.exists()).toBe(true);
    const rows = longestCard.findAll(".stats-rank-row");
    expect(rows).toHaveLength(2);
    expect(rows[0].text()).toContain("Epic Tome");
    expect(rows[1].text()).toContain("Short Essay");
  });

  it("CommandPalette cycles interface density and toggles cover art", async () => {
    const ui = useUi();
    ui.density = "cozy";
    const startCovers = ui.prefs.showCovers;

    const wrapper = mount(CommandPalette, {
      props: { open: true },
      global: { plugins: plugins() as any },
    });
    await flushPromises();

    const items = Array.from(document.body.querySelectorAll<HTMLElement>(".cp-item"));
    const densityRow = items.find((el) => el.textContent?.includes("Cycle interface density"));
    expect(densityRow).toBeDefined();
    densityRow!.click();
    expect(ui.density).toBe("spacious");

    const coversRow = items.find((el) => el.textContent?.includes("Show cover art"));
    expect(coversRow).toBeDefined();
    coversRow!.click();
    expect(ui.prefs.showCovers).toBe(!startCovers);

    wrapper.unmount();
  });
});
