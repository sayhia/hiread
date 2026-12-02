// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import i18n from "../i18n";
import { useUi } from "../stores/ui";

const { toggleFullscreenMock } = vi.hoisted(() => ({
  toggleFullscreenMock: vi.fn(async () => true),
}));

vi.mock("../api", () => ({
  toggleFullscreen: () => toggleFullscreenMock(),
  setSetting: vi.fn(async () => {}),
  refreshTray: vi.fn(async () => {}),
}));

import BookActions from "./reader/shared/BookActions.vue";
import HighlightRangePopover from "./highlights/HighlightRangePopover.vue";
import ResizeHandle from "./ResizeHandle.vue";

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

describe("Round 1 Audit — Component Coverage & A11y", () => {
  it("R1-48: BookActions emits favorite/finish and toggles focusMode cleanly", async () => {
    const { plugins } = makePlugins();
    const ui = useUi();
    const wrapper = mount(BookActions, {
      props: { isFavorite: false, isFinished: true },
      global: { plugins },
    });

    const buttons = wrapper.findAll("button.tb-btn");
    expect(buttons).toHaveLength(3);
    expect(buttons[0].attributes("aria-pressed")).toBe("false");
    expect(buttons[1].attributes("aria-pressed")).toBe("true");

    await buttons[0].trigger("click");
    expect(wrapper.emitted("favorite")).toHaveLength(1);

    await buttons[1].trigger("click");
    expect(wrapper.emitted("finish")).toHaveLength(1);

    await buttons[2].trigger("click");
    await flushPromises();
    expect(toggleFullscreenMock).toHaveBeenCalledTimes(1);
    expect(ui.focusMode).toBe(true);
  });

  it("R1-49: HighlightRangePopover validates date ranges, carries aria-labels, and emits apply", async () => {
    const { plugins } = makePlugins();
    const wrapper = mount(HighlightRangePopover, {
      props: {
        visible: true,
        pos: { left: 40, top: 60 },
        from: "2026-11-10",
        to: "2026-11-05",
      },
      global: { plugins, stubs: { Teleport: true } },
    });

    const inputs = wrapper.findAll('input[type="date"]');
    expect(inputs).toHaveLength(2);
    expect(inputs[0].attributes("aria-label")).toBeTruthy();
    expect(inputs[1].attributes("aria-label")).toBeTruthy();

    // Invalid range (from > to) disables apply
    expect(wrapper.find(".hl-digest-popover-apply").attributes("disabled")).toBeDefined();

    await wrapper.setProps({ to: "2026-11-20" });
    expect(wrapper.find(".hl-digest-popover-apply").attributes("disabled")).toBeUndefined();
    await wrapper.find(".hl-digest-popover-apply").trigger("click");
    expect(wrapper.emitted("apply")).toHaveLength(1);
  });

  it("R1-50: ResizeHandle nudges pane width via keyboard arrows and clamps within bounds", async () => {
    const wrapper = mount(ResizeHandle, {
      props: {
        width: 240,
        side: "right",
        min: 180,
        max: 360,
        label: "Resize sidebar",
      },
    });

    const sep = wrapper.find('[role="separator"]');
    expect(sep.attributes("aria-label")).toBe("Resize sidebar");

    await sep.trigger("keydown", { key: "ArrowRight" });
    expect(wrapper.emitted("resize")?.[0]).toEqual([256]);

    await sep.trigger("keydown", { key: "ArrowLeft", shiftKey: true });
    expect(wrapper.emitted("resize")?.[1]).toEqual([192]);
  });
});
