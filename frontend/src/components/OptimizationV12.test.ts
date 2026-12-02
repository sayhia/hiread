// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import i18n from "../i18n";
import * as api from "../api";
import CommandPalette from "./CommandPalette.vue";
import HighlightReviewList from "./HighlightReviewList.vue";
import type { Book, HighlightWithContext } from "../types";

vi.mock("../api", () => ({
  listBooks: vi.fn().mockResolvedValue([]),
  listCollections: vi.fn().mockResolvedValue([]),
  listTags: vi.fn().mockResolvedValue([]),
  searchLibrary: vi.fn().mockResolvedValue([]),
  setSetting: vi.fn().mockResolvedValue(undefined),
}));

function plugins() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return [i18n, [VueQueryPlugin, { queryClient: qc }]];
}

describe("V12 Optimization Suite", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    vi.clearAllMocks();
    document.body.innerHTML = "";
    i18n.global.locale.value = "en";
  });

  it("CommandPalette surfaces Recently read books first when opened with an empty query", async () => {
    const books = [
      {
        id: 11,
        title: "Invisible Cities",
        author: "Italo Calvino",
        format: "epub",
        percent: 0.42,
        isFavorite: true,
        isFinished: false,
      },
    ] as unknown as Book[];
    vi.mocked(api.listBooks).mockResolvedValue(books);

    const wrapper = mount(CommandPalette, {
      props: { open: true },
      global: { plugins: plugins() as any },
    });
    await flushPromises();

    const groups = document.body.querySelectorAll(".cp-group-title");
    expect(groups.length).toBeGreaterThanOrEqual(2);
    expect(groups[0].textContent).toContain("Recently read");

    const firstOption = document.body.querySelector<HTMLElement>("#cp-option-0");
    expect(firstOption?.textContent).toContain("Invisible Cities");

    firstOption?.click();
    await flushPromises();
    expect(wrapper.emitted("navigateBook")).toEqual([[11]]);
    wrapper.unmount();
  });

  it("HighlightReviewList tracks review progress bar completion and emits card event", async () => {
    const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
    const rows: HighlightWithContext[] = [
      {
        id: 501,
        bookId: 1,
        bookTitle: "Meditations",
        bookAuthor: "Marcus Aurelius",
        chapterIndex: 0,
        chapterTitle: "Book I",
        quote: "The impediment to action advances action.",
        prefix: "",
        suffix: "",
        textOffset: 0,
        color: "yellow",
        note: "Stoic classic",
        createdAt: threeDaysAgo,
      },
    ];

    const wrapper = mount(HighlightReviewList, {
      props: { allRows: rows },
      global: { plugins: plugins() as any },
    });
    await flushPromises();

    expect(wrapper.find(".hl-review-progress-track").exists()).toBe(true);
    await wrapper.find(".hl-review-check-btn").trigger("click");
    await flushPromises();

    expect(wrapper.find(".hl-review-progress-pill.complete").text()).toContain("All reviewed!");
    expect(wrapper.find(".hl-review-progress-fill.complete").exists()).toBe(true);

    await wrapper.find(".hlc-card-btn").trigger("click");
    expect(wrapper.emitted("card")?.[0]?.[0]).toMatchObject({ id: 501 });
    wrapper.unmount();
  });
});
