// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import i18n from "../i18n";
import ShortcutsSection from "./settings/ShortcutsSection.vue";
import ImageViewer from "./ImageViewer.vue";
import ReaderTypography from "./reader/shared/ReaderTypography.vue";

vi.mock("../api", () => ({
  setSetting: vi.fn().mockResolvedValue(undefined),
  getSetting: vi.fn().mockResolvedValue(null),
  refreshTray: vi.fn().mockResolvedValue(undefined),
  listInstalledFonts: vi.fn().mockResolvedValue([]),
}));

function plugins() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return [i18n, [VueQueryPlugin, { queryClient: qc }]];
}

describe("100-Round Optimization Suite (V16)", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    vi.clearAllMocks();
    document.body.innerHTML = "";
    i18n.global.locale.value = "en";
  });

  it("ShortcutsSection filters by category pill and copies Markdown cheat sheet", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    const wrapper = mount(ShortcutsSection, {
      global: { plugins: plugins() as any },
    });
    await flushPromises();

    const pills = wrapper.findAll(".s-shortcuts-pill");
    expect(pills.length).toBe(6); // All + 5 categories
    expect(wrapper.findAll(".settings-group")).toHaveLength(5);

    // Filter to Global (last pill)
    await pills[5].trigger("click");
    expect(wrapper.findAll(".settings-group")).toHaveLength(1);
    expect(wrapper.find(".settings-group-title").text()).toBe("Global");

    await wrapper.find(".s-shortcuts-copy-btn").trigger("click");
    await flushPromises();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0][0]).toContain("## Global");
    wrapper.unmount();
  });

  it("ImageViewer rotates 90 degrees via button and R key, and resets on 0", async () => {
    const wrapper = mount(ImageViewer, {
      props: {
        srcs: ["data:image/png;base64,iVBORw0KGgo="],
        alts: ["Figure 1"],
        index: 0,
      },
      global: { plugins: plugins() as any },
    });
    await flushPromises();

    const img = wrapper.find<HTMLImageElement>(".iv-img");
    expect(img.attributes("style")).toContain("rotate(0deg)");

    await wrapper.find(".iv-rotate-btn").trigger("click");
    expect(img.attributes("style")).toContain("rotate(90deg)");

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "r", bubbles: true }));
    await flushPromises();
    expect(img.attributes("style")).toContain("rotate(180deg)");

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "0", bubbles: true }));
    await flushPromises();
    expect(img.attributes("style")).toContain("rotate(0deg)");
    wrapper.unmount();
  });

  it("ReaderTypography renders a live typography preview strip on the Text tab", async () => {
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

    // Ensure Text tab is active
    const typeTab = wrapper.findAll('[role="tab"]')[0];
    await typeTab.trigger("click");
    await flushPromises();

    const preview = wrapper.find(".rp-live-preview");
    expect(preview.exists()).toBe(true);
    expect(preview.text()).toContain("The quick brown fox");
    wrapper.unmount();
  });
});
