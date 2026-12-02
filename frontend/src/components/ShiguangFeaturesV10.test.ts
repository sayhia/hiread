// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import i18n from "../i18n";
import { useUi } from "../stores/ui";
import ReaderTypography from "./reader/shared/ReaderTypography.vue";
import HighlightPopover from "./HighlightPopover.vue";
import { applyHighlights } from "../lib/highlightDom";
import { getHighlightStyle, setHighlightStyle } from "../lib/highlightStyles";
import type { Highlight } from "../types";

vi.mock("../api", () => ({
  setSetting: vi.fn().mockResolvedValue(undefined),
  getSetting: vi.fn().mockResolvedValue(null),
  refreshTray: vi.fn().mockResolvedValue(undefined),
  listInstalledFonts: vi.fn().mockResolvedValue([]),
  listAllHighlights: vi.fn().mockResolvedValue([]),
  setHighlightColor: vi.fn().mockResolvedValue(undefined),
  updateHighlightNote: vi.fn().mockResolvedValue(undefined),
}));

const TODAY = new Date().toISOString();

function plugins() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return [i18n, [VueQueryPlugin, { queryClient: qc }]];
}

describe("Shiguang Reader Signature Features (V10)", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    vi.clearAllMocks();
    document.body.innerHTML = "";
    i18n.global.locale.value = "en";
  });

  it("ReaderTypography applies Hardcover, Magazine, and Minimal editorial layout presets", async () => {
    const ui = useUi();
    const wrapper = mount(ReaderTypography, {
      props: {
        bookId: 1,
        isPdf: false,
        onClose: vi.fn(),
        onOpenSettings: vi.fn(),
      },
      global: { plugins: plugins() as any },
    });
    await flushPromises();

    // Switch to Layout tab
    const layoutTab = wrapper.findAll('[role="tab"]').find((b) => b.text() === "Layout");
    expect(layoutTab).toBeDefined();
    await layoutTab!.trigger("click");
    await flushPromises();

    const btns = wrapper.findAll(".rp-editorial-btn");
    expect(btns).toHaveLength(3);

    // Hardcover
    await btns[0].trigger("click");
    expect(ui.readerTypeset).toBe("book");
    expect(ui.readerJustify).toBe(true);
    expect(ui.readerDropCap).toBe("double");

    // Magazine
    await btns[1].trigger("click");
    expect(ui.readerTypeset).toBe("modern");
    expect(ui.readerColumns).toBe(2);

    // Minimal
    await btns[2].trigger("click");
    expect(ui.readerTypeset).toBe("web");
    expect(ui.readerTexture).toBe("none");
    expect(ui.readerColumns).toBe(1);
    wrapper.unmount();
  });

  it("HighlightPopover switches mark styles and highlightDom applies data-hl-style", async () => {
    const hl: Highlight = {
      id: 42,
      bookId: 1,
      chapterIndex: 0,
      quote: "deliberate focus",
      prefix: "with ",
      suffix: " every day",
      textOffset: 5,
      color: "blue",
      note: "",
      createdAt: TODAY,
    };

    const host = document.createElement("div");
    host.innerHTML = "<p>with deliberate focus every day</p>";
    document.body.appendChild(host);

    setHighlightStyle(42, "wavy");
    applyHighlights(host, [hl]);
    const mark = host.querySelector<HTMLElement>('mark[data-hl="42"]')!;
    expect(mark.dataset.hlStyle).toBe("wavy");

    const wrapper = mount(HighlightPopover, {
      props: {
        hl,
        x: 100,
        y: 100,
        onClose: vi.fn(),
      },
      global: { plugins: plugins() as any },
    });
    await flushPromises();

    const styleBtns = document.body.querySelectorAll<HTMLButtonElement>(".hl-style-btn");
    expect(styleBtns).toHaveLength(4);
    styleBtns[3].click(); // strike
    await flushPromises();

    expect(getHighlightStyle(42)).toBe("strike");
    expect(mark.dataset.hlStyle).toBe("strike");
    wrapper.unmount();
  });
});
