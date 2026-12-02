// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import i18n from "../i18n";
import { useUi } from "../stores/ui";

const { setSettingMock, applyNetworkMock } = vi.hoisted(() => ({
  setSettingMock: vi.fn(async (_k: string, _v: string) => {}),
  applyNetworkMock: vi.fn(async () => {}),
}));

vi.mock("../api", () => ({
  getSetting: vi.fn(async () => null),
  setSetting: (k: string, v: string) => setSettingMock(k, v),
  applyNetworkSettings: () => applyNetworkMock(),
  listInstalledFonts: vi.fn(async () => []),
  refreshTray: vi.fn(async () => {}),
}));

import ConfirmDialog from "./ConfirmDialog.vue";
import FontPicker from "./settings/FontPicker.vue";
import AppearanceSection from "./settings/AppearanceSection.vue";
import NetworkGroup from "./settings/NetworkGroup.vue";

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

describe("Hundred-Round V21 Optimization Suite", () => {
  it("Track A: ConfirmDialog renders status icon badge and emits confirm/cancel cleanly", async () => {
    const { plugins } = makePlugins();
    const wrapper = mount(ConfirmDialog, {
      props: {
        title: "Delete Book",
        message: "This action cannot be undone.",
        confirmLabel: "Delete",
        danger: true,
      },
      global: { plugins, stubs: { Teleport: true } },
    });

    expect(wrapper.find(".confirm-dialog-ico.danger").exists()).toBe(true);
    await wrapper.find("button.s-btn.primary").trigger("click");
    expect(wrapper.emitted("confirm")).toHaveLength(1);
  });

  it("Track B: FontPicker displays available font count badge and 1-click reset when non-default", async () => {
    const { plugins } = makePlugins();
    const ui = useUi();
    ui.setReaderFont("serif");

    const wrapper = mount(FontPicker, {
      props: {
        axis: "reader",
        label: "Reading Font",
        desc: "Body text face",
      },
      global: { plugins },
    });

    expect(Number(wrapper.find(".font-pick-count").text())).toBeGreaterThan(3);
    const resetBtn = wrapper.find(".font-pick-reset");
    expect(resetBtn.exists()).toBe(true);

    await resetBtn.trigger("click");
    expect(ui.readerFont).toBe("sans");
    expect(wrapper.find(".font-pick-reset").exists()).toBe(false);
  });

  it("Track C: AppearanceSection shows 1-click Reset Appearance button when customized and restores defaults", async () => {
    const { plugins } = makePlugins();
    const ui = useUi();
    ui.setTheme("dark");
    ui.setAccent("emerald");
    ui.setDensity("compact");

    const wrapper = mount(AppearanceSection, { global: { plugins } });
    const resetBtn = wrapper.find(".s-appearance-reset");
    expect(resetBtn.exists()).toBe(true);

    await resetBtn.trigger("click");
    expect(ui.theme).toBe("light");
    expect(ui.accent).toBe("azure");
    expect(ui.density).toBe("cozy");
    expect(wrapper.find(".s-appearance-reset").exists()).toBe(false);
  });

  it("Track D: NetworkGroup provides quick timeout presets (15s/30s/60s) that persist immediately", async () => {
    const { plugins } = makePlugins();
    const wrapper = mount(NetworkGroup, { global: { plugins } });
    await flushPromises();

    const presets = wrapper.findAll(".s-net-preset-btn");
    expect(presets).toHaveLength(3);
    expect(presets[1].classes()).toContain("on");

    await presets[2].trigger("click");
    await flushPromises();
    expect(presets[2].classes()).toContain("on");
    expect(setSettingMock).toHaveBeenCalledWith("net_timeout_sec", "60");
    expect(applyNetworkMock).toHaveBeenCalled();
  });
});
