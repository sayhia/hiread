// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import i18n from "../i18n";
import SettingsDialog from "./SettingsDialog.vue";
import ChapterSummary from "./reader/shared/ChapterSummary.vue";
import PdfControlsBar from "./reader/pdf/PdfControlsBar.vue";

vi.mock("../api", () => ({
  appInfo: vi.fn().mockResolvedValue({ version: "1.0.0" }),
  getSetting: vi.fn().mockResolvedValue(null),
  setSetting: vi.fn().mockResolvedValue(undefined),
  refreshTray: vi.fn().mockResolvedValue(undefined),
  listInstalledFonts: vi.fn().mockResolvedValue([]),
  listFontCatalog: vi.fn().mockResolvedValue([]),
  listAiProviders: vi.fn().mockResolvedValue([]),
  storageStats: vi.fn().mockResolvedValue({ dbBytes: 1024, bookCount: 0, chapterCount: 0 }),
  aiSummarize: vi.fn(),
}));

function plugins() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return [i18n, [VueQueryPlugin, { queryClient: qc }]];
}

describe("100-Round Optimization Suite (V15)", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    vi.clearAllMocks();
    document.body.innerHTML = "";
    i18n.global.locale.value = "en";
  });

  it("SettingsDialog supports number-key section switching and empty-search reset", async () => {
    const wrapper = mount(SettingsDialog, {
      props: { initialSection: "general" },
      global: { plugins: plugins() as any },
    });
    await flushPromises();

    const win = document.body.querySelector<HTMLElement>(".settings-window")!;
    win.dispatchEvent(new KeyboardEvent("keydown", { key: "2", bubbles: true }));
    await flushPromises();
    expect(document.body.querySelector(".settings-header h2")?.textContent).toBe("Appearance");

    const input = document.body.querySelector<HTMLInputElement>(".settings-nav-search input")!;
    input.value = "zzz-nomatch";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await flushPromises();

    expect(document.body.querySelector(".settings-nav-empty")).not.toBeNull();
    document.body.querySelector<HTMLButtonElement>(".settings-nav-reset")!.click();
    await flushPromises();
    expect(document.body.querySelectorAll(".settings-nav-item")).toHaveLength(7);
    wrapper.unmount();
  });

  it("ChapterSummary opens QuoteCardModal from the summary card button", async () => {
    const wrapper = mount(ChapterSummary, {
      props: {
        bookId: 1,
        chapterIndex: 0,
        initial: "Systems thinking reveals feedback loops behind complex behavior.",
        onClose: vi.fn(),
        onOpenSettings: vi.fn(),
      },
      global: { plugins: plugins() as any },
    });
    await flushPromises();

    await wrapper.find(".chapter-summary-card-btn").trigger("click");
    await flushPromises();

    expect(document.body.querySelector(".quote-card-modal")).not.toBeNull();
    expect(document.body.querySelector(".qc-quote-text")?.textContent).toContain("Systems thinking");
    wrapper.unmount();
  });

  it("PdfControlsBar scrubs to the clicked page along the progress bar", async () => {
    const wrapper = mount(PdfControlsBar, {
      props: {
        bookId: 3,
        currentPage: 1,
        pageCount: 10,
        zoom: 1,
        cropped: false,
        showPage: true,
        clockText: "",
      },
      global: { plugins: plugins() as any },
    });

    const scrubber = wrapper.find(".pdf-bar-scrubber");
    expect(scrubber.exists()).toBe(true);
    vi.spyOn(scrubber.element, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      right: 200,
      bottom: 4,
      width: 200,
      height: 4,
      x: 0,
      y: 0,
      toJSON: () => {},
    });

    await scrubber.trigger("click", { clientX: 100 });
    expect(wrapper.emitted("go-to-page")).toEqual([[6]]);
    wrapper.unmount();
  });
});
