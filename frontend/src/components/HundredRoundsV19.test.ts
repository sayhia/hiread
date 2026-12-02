// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import i18n from "../i18n";

const createTagMock = vi.fn(async (_name: string) => 99);
const setBookTagMock = vi.fn(async (_bookId: number, _tagId: number, _on: boolean) => {});

vi.mock("../api", () => ({
  saveProgress: vi.fn(async () => {}),
  listHighlights: vi.fn(async () => []),
  listTags: vi.fn(async () => [
    { id: 1, name: "Sci-Fi", color: "azure", bookCount: 5 },
    { id: 2, name: "History", color: "amber", bookCount: 3 },
    { id: 3, name: "Philosophy", color: "emerald", bookCount: 2 },
    { id: 4, name: "Design", color: "violet", bookCount: 4 },
  ]),
  getBook: vi.fn(async () => ({ id: 10, tags: [{ id: 1, name: "Sci-Fi", color: "azure" }] })),
  createTag: (name: string) => createTagMock(name),
  setBookTag: (bookId: number, tagId: number, on: boolean) => setBookTagMock(bookId, tagId, on),
  coverBytes: vi.fn(async () => new Uint8Array()),
  setSetting: vi.fn(async () => {}),
  refreshTray: vi.fn(async () => {}),
}));

import PdfTextView from "./reader/pdf/PdfTextView.vue";
import TagPicker from "./TagPicker.vue";
import BookCard from "./BookCard.vue";

function makePlugins() {
  const pinia = createPinia();
  setActivePinia(pinia);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { pinia, plugins: [pinia, [VueQueryPlugin, { queryClient: qc }], i18n] as any[] };
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  Element.prototype.scrollTo = vi.fn();
});

describe("Hundred-Round V19 Optimization Suite", () => {
  it("Track A: PdfTextView renders page nav controls, live percentage, and copy feedback", async () => {
    const { plugins } = makePlugins();
    const writeText = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const wrapper = mount(PdfTextView, {
      props: {
        bookId: 10,
        blocks: [
          { kind: "heading", page: 1, text: "Chapter 1" },
          { kind: "para", page: 1, text: "First page prose." },
          { kind: "para", page: 2, text: "Second page prose." },
        ],
        loading: false,
        page: 1,
        pages: 2,
      },
      global: { plugins },
    });

    expect(wrapper.find(".pdf-text-pct").text()).toBe("50%");
    const navBtns = wrapper.findAll(".pdf-text-nav-btn");
    expect(navBtns).toHaveLength(2);
    expect(navBtns[0].attributes("disabled")).toBeDefined();
    expect(navBtns[1].attributes("disabled")).toBeUndefined();

    await navBtns[1].trigger("click");
    expect(wrapper.emitted("page")?.[0]).toEqual([2]);

    const copyBtn = wrapper.find(".pdf-text-copy-btn");
    await copyBtn.trigger("click");
    await flushPromises();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(copyBtn.classes()).toContain("copied");
  });

  it("Track B: TagPicker shows tag counts and allows 1-click quick-create from non-matching filter", async () => {
    const { plugins } = makePlugins();
    const wrapper = mount(TagPicker, {
      props: {
        bookId: 10,
        attached: [1],
        x: 100,
        y: 100,
        onClose: vi.fn(),
      },
      global: {
        plugins,
        stubs: { Teleport: true },
      },
    });
    await flushPromises();

    expect(wrapper.findAll(".tag-picker-count").length).toBeGreaterThanOrEqual(4);
    const searchInput = wrapper.find('.tag-picker-search input[type="search"]');
    expect(searchInput.exists()).toBe(true);

    await searchInput.setValue("Quantum");
    const quickCreate = wrapper.find(".tag-picker-quick-create");
    expect(quickCreate.exists()).toBe(true);
    expect(quickCreate.text()).toContain("Quantum");

    await quickCreate.trigger("click");
    await flushPromises();
    expect(createTagMock).toHaveBeenCalledWith("Quantum");
    expect(setBookTagMock).toHaveBeenCalledWith(10, 99, true);
  });

  it("Track C: BookCard exposes list-view finish toggle and extra-tag tooltip", async () => {
    const { plugins } = makePlugins();
    const book: any = {
      id: 7,
      title: "The Left Hand of Darkness",
      author: "Ursula K. Le Guin",
      format: "epub",
      hasCover: false,
      percent: 0.45,
      charCount: 30000,
      isFavorite: false,
      isFinished: false,
      tags: [
        { id: 1, name: "Sci-Fi", color: "azure" },
        { id: 2, name: "Classic", color: "amber" },
        { id: 3, name: "Hugo", color: "emerald" },
        { id: 4, name: "Nebula", color: "violet" },
      ],
    };

    const wrapper = mount(BookCard, {
      props: { book },
      global: { plugins },
    });

    const extraTag = wrapper.find(".book-tag-more");
    expect(extraTag.exists()).toBe(true);
    expect(extraTag.attributes("title")).toBe("Hugo, Nebula");

    const finishBtn = wrapper.find(".book-row-finish-btn");
    expect(finishBtn.exists()).toBe(true);
    await finishBtn.trigger("click");
    expect(wrapper.emitted("toggle-flag")).toEqual([["finished"]]);
  });
});
