// Tests for the Scrolltide-inspired library showcase, cloth-bound fallback
// covers, hover Preview pill, and BookPreviewModal "Look inside" chapter index.
//
// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createI18n } from "vue-i18n";
import en from "../locales/en.json";
import type { Book, BookDetail } from "../types";

const walden: Book = {
  id: 1,
  title: "Walden",
  author: "Henry David Thoreau",
  language: "en",
  publisher: "Ticknor and Fields",
  format: "epub",
  fileName: "walden.epub",
  fileSize: 5505,
  collectionId: 2,
  hasCover: false,
  chapterCount: 2,
  charCount: 900,
  pageCount: 0,
  addedAt: "2026-08-05 12:00:00",
  lastReadAt: "2026-08-05 13:00:00",
  isFinished: false,
  isFavorite: true,
  percent: 0.42,
  tags: [{ id: 1, name: "essays", color: "moss", position: 0, bookCount: 1 }],
};

const moby: Book = {
  ...walden,
  id: 2,
  title: "Moby-Dick",
  author: "Herman Melville",
  format: "pdf",
  percent: 0.15,
  isFavorite: false,
  tags: [],
};

const waldenDetail: BookDetail = {
  ...walden,
  description: "Reflections upon simple living in natural surroundings.",
  identifier: "urn:uuid:walden",
  publishedAt: "1854",
  chapters: [
    { index: 0, title: "Economy", level: 0, href: "OEBPS/ch1.xhtml", charCount: 600 },
    { index: 1, title: "Solitude", level: 1, href: "OEBPS/ch2.xhtml", charCount: 300 },
  ],
  progress: { chapterIndex: 1, chapterRatio: 0.5, page: 1, percent: 0.42, updatedAt: "" },
};

vi.mock("../api", () => ({
  listBooks: vi.fn(async () => [walden, moby]),
  getBook: vi.fn(async () => waldenDetail),
  coverBytes: vi.fn(async () => new Uint8Array()),
  libraryCounts: vi.fn(async () => ({ all: 2, reading: 2, finished: 0, favorite: 1, highlights: 0 })),
  listCollections: vi.fn(async () => [{ id: 2, name: "Nature", position: 0, bookCount: 2 }]),
  listTags: vi.fn(async () => []),
  setBookFlag: vi.fn(async () => {}),
  setBookCollection: vi.fn(async () => {}),
  deleteBook: vi.fn(async () => {}),
  pickAndImport: vi.fn(async () => []),
  importBytes: vi.fn(async () => ({ fileName: "", bookId: 0, title: "", duplicate: false, error: "" })),
  setWindowBackground: vi.fn(async () => {}),
  setSetting: vi.fn(async () => {}),
  getSetting: vi.fn(async () => null),
}));

vi.mock("@wailsio/runtime", () => ({
  Events: { On: () => () => {} },
  Browser: { OpenURL: async () => {} },
}));

const i18n = createI18n({ legacy: false, locale: "en", messages: { en } });
let pinia: ReturnType<typeof createPinia>;
let testClient: QueryClient;

function globals() {
  const vueQuery: [typeof VueQueryPlugin, Record<string, unknown>] = [
    VueQueryPlugin,
    { queryClient: testClient },
  ];
  return {
    plugins: [pinia, vueQuery, i18n],
  };
}

class FakeResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;

let origGetRect: typeof Element.prototype.getBoundingClientRect;
let origOffsetWidth: PropertyDescriptor | undefined;
let origOffsetHeight: PropertyDescriptor | undefined;
let origClientWidth: PropertyDescriptor | undefined;
let origClientHeight: PropertyDescriptor | undefined;

beforeEach(async () => {
  pinia = createPinia();
  setActivePinia(pinia);
  testClient = new QueryClient();
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
    cb(performance.now());
    return 0;
  });
  vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
  vi.clearAllMocks();
  globalThis.URL.createObjectURL = vi.fn(() => "blob:mock");
  globalThis.URL.revokeObjectURL = vi.fn();

  origGetRect = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = () =>
    ({ width: 900, height: 640, top: 0, left: 0, bottom: 640, right: 900, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  origOffsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
  origOffsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight");
  origClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
  origClientHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => 900 });
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get: () => 640 });
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 900 });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 640 });
});

afterEach(() => {
  Element.prototype.getBoundingClientRect = origGetRect;
  if (origOffsetWidth) Object.defineProperty(HTMLElement.prototype, "offsetWidth", origOffsetWidth);
  if (origOffsetHeight) Object.defineProperty(HTMLElement.prototype, "offsetHeight", origOffsetHeight);
  if (origClientWidth) Object.defineProperty(HTMLElement.prototype, "clientWidth", origClientWidth);
  if (origClientHeight) Object.defineProperty(HTMLElement.prototype, "clientHeight", origClientHeight);
});

describe("Scrolltide-inspired Library Showcase & BookPreviewModal", () => {
  it("renders cloth-bound coverless editions and opens BookPreviewModal from the Preview pill without opening the reader", async () => {
    const Library = (await import("./Library.vue")).default;
    const { useUi } = await import("../stores/ui");
    const ui = useUi();
    ui.setViewMode("grid");

    const wrapper = mount(Library, { global: globals() });
    await flushPromises();

    // Coverless books receive cloth-edition bindings with deterministic tones.
    const clothCovers = wrapper.findAll(".book-card .cloth-edition");
    expect(clothCovers.length).toBeGreaterThanOrEqual(2);
    expect(clothCovers[0].attributes("data-binding")).toBeTruthy();

    // Fanned 3D arc displays both books in ShelfShowcase.
    const fanItems = wrapper.findAll(".showcase-fan-item");
    expect(fanItems).toHaveLength(2);
    expect(wrapper.find(".library-hero-title").text()).toBe("Walden");

    // Clicking the second fanned cover switches the spotlight card without opening the reader.
    await fanItems[1].trigger("click");
    await flushPromises();
    expect(wrapper.find(".library-hero-title").text()).toBe("Moby-Dick");
    expect(ui.selectedBookId).toBeNull();

    // Clicking the Preview pill on the first BookCard opens BookPreviewModal.
    const previewPill = wrapper.findAll(".book-preview-pill")[0];
    await previewPill.trigger("click");
    await flushPromises();
    expect(ui.selectedBookId).toBeNull();

    const modal = wrapper.find(".preview-modal");
    expect(modal.exists()).toBe(true);
    expect(modal.attributes("aria-labelledby")).toBe("preview-modal-title");
    expect(modal.find(".preview-title").text()).toBe("Walden");
    expect(modal.find(".preview-stage-pills").text()).not.toContain("42%");
    expect(modal.find(".preview-chips").text()).toContain("2 CHAPTERS");
    expect(modal.text()).toContain("Reflections upon simple living");
    expect(modal.text()).toContain("Nature");
    // Ensure interactive card actions are not nested inside [role="button"]
    expect(wrapper.findAll('[role="button"] button')).toHaveLength(0);

    // Look inside chapter index renders dotted-leader chapter rows; clicking jumps to that chapter.
    const tocRows = modal.findAll(".preview-toc-row");
    expect(tocRows).toHaveLength(2);
    expect(tocRows[0].text()).toContain("01");
    expect(tocRows[0].text()).toContain("Economy");

    await tocRows[1].trigger("click");
    await flushPromises();
    expect(ui.selectedBookId).toBe(1);
    expect(ui.consumePendingChapter()).toBe(1);
    expect(wrapper.find(".preview-modal").exists()).toBe(false);

    wrapper.unmount();
  });

  it("closes BookPreviewModal on Escape and triggers edit-details action", async () => {
    const BookPreviewModal = (await import("./BookPreviewModal.vue")).default;
    const wrapper = mount(BookPreviewModal, {
      props: { bookId: 1 },
      global: globals(),
    });
    await flushPromises();

    expect(wrapper.find(".preview-modal").exists()).toBe(true);
    await wrapper.find(".preview-cta-secondary").trigger("click");
    expect(wrapper.emitted("edit-details")).toEqual([[1]]);
    expect(wrapper.emitted("close")).toHaveLength(1);

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(wrapper.emitted("close")).toHaveLength(2);

    wrapper.unmount();
  });
});
