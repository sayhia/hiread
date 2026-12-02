// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import i18n from "../i18n";

const storageStatsMock = vi.fn(async () => ({
  bookCount: 10,
  chapterCount: 120,
  dbBytes: 20 * 1024 * 1024,
  resourceBytes: 16 * 1024 * 1024,
}));

vi.mock("../api", () => ({
  storageStats: () => storageStatsMock(),
  vacuumDb: vi.fn(async () => {}),
  setSetting: vi.fn(async () => {}),
  refreshTray: vi.fn(async () => {}),
}));

import HighlightCard from "./HighlightCard.vue";
import StorageGroup from "./settings/StorageGroup.vue";
import PromptDialog from "./PromptDialog.vue";

function makePlugins() {
  const pinia = createPinia();
  setActivePinia(pinia);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { pinia, plugins: [pinia, [VueQueryPlugin, { queryClient: qc }], i18n] as any[] };
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe("Hundred-Round V20 Optimization Suite", () => {
  it("Track A: HighlightCard toggles inline expansion for long quotes without triggering select", async () => {
    const { plugins } = makePlugins();
    const longQuote = "A".repeat(180);
    const wrapper = mount(HighlightCard, {
      props: {
        highlight: {
          id: 1,
          bookId: 5,
          bookTitle: "Dune",
          chapterIndex: 0,
          chapterTitle: "Chapter 1",
          quote: longQuote,
          note: "Great passage",
          color: "amber",
          createdAt: "2026-11-29 10:00:00",
        } as any,
      },
      global: { plugins },
    });

    const expandBtn = wrapper.find(".hlc-expand-btn");
    expect(expandBtn.exists()).toBe(true);
    expect(expandBtn.attributes("aria-expanded")).toBe("false");

    await expandBtn.trigger("click");
    expect(expandBtn.attributes("aria-expanded")).toBe("true");
    expect(wrapper.find(".hlc-quote").classes()).toContain("expanded");
    expect(wrapper.emitted("select")).toBeUndefined();
  });

  it("Track B: StorageGroup displays avg size per book and supports 1-click refresh", async () => {
    const { plugins } = makePlugins();
    const wrapper = mount(StorageGroup, { global: { plugins } });
    await flushPromises();

    expect(wrapper.find(".s-storage-avg").exists()).toBe(true);
    expect(wrapper.find(".s-storage-avg").text()).toContain("2.0 MB");

    const callsBefore = storageStatsMock.mock.calls.length;
    await wrapper.find(".s-storage-refresh").trigger("click");
    await flushPromises();
    expect(storageStatsMock.mock.calls.length).toBeGreaterThan(callsBefore);
  });

  it("Track C: PromptDialog shows live character counter and clears input on clear button click", async () => {
    const { plugins } = makePlugins();
    const wrapper = mount(PromptDialog, {
      props: {
        title: "Rename Shelf",
        initial: "Favorites",
      },
      global: {
        plugins,
        stubs: { Teleport: true },
      },
    });

    expect(wrapper.find(".prompt-char-count").text()).toBe("9");
    const clearBtn = wrapper.find(".prompt-input-clear");
    expect(clearBtn.exists()).toBe(true);

    await clearBtn.trigger("click");
    expect((wrapper.find("input.modal-input").element as HTMLInputElement).value).toBe("");
    expect(wrapper.find(".prompt-char-count").exists()).toBe(false);
    expect(wrapper.find("button.s-btn.primary").attributes("disabled")).toBeDefined();
  });
});
