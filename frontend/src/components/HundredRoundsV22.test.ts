// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import i18n from "../i18n";
import { useUi } from "../stores/ui";

const { listFontsMock, clearLibraryMock } = vi.hoisted(() => ({
  listFontsMock: vi.fn(async () => [
    { id: "f1", label: "LXGW WenKai", axis: "both", bytes: 4 * 1024 * 1024, license: "OFL", source: "" },
    { id: "f2", label: "Newsreader", axis: "reader", bytes: 1024 * 1024, license: "OFL", source: "" },
  ]),
  clearLibraryMock: vi.fn(async () => {}),
}));

vi.mock("../api", () => ({
  getSetting: vi.fn(async (k: string) => (k === "translate_engine" ? "deepl" : k === "translate_auto" ? "1" : "")),
  setSetting: vi.fn(async () => {}),
  listInstalledFonts: () => listFontsMock(),
  deleteFont: vi.fn(async () => {}),
  clearLibrary: () => clearLibraryMock(),
  resetSettings: vi.fn(async () => {}),
  refreshTray: vi.fn(async () => {}),
}));

import ContextMenu from "./ContextMenu.vue";
import AiSettingsGroup from "./settings/AiSettingsGroup.vue";
import FontStorage from "./settings/FontStorage.vue";
import DangerZone from "./settings/DangerZone.vue";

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

describe("V22 Optimization Suite", () => {
  it("Track A: ContextMenu activates menuitem on Enter/Space keyboard press", async () => {
    const { plugins } = makePlugins();
    const onClick = vi.fn();
    const onClose = vi.fn();
    const wrapper = mount(ContextMenu, {
      props: {
        x: 50,
        y: 50,
        items: [{ label: "Rename", onClick }],
        onClose,
      },
      global: { plugins, stubs: { Teleport: true } },
    });

    const item = wrapper.find(".ctx-item");
    await item.trigger("keydown.enter");
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("Track B: AiSettingsGroup displays live translation summary pill with engine & AUTO badge", async () => {
    const { plugins } = makePlugins();
    const wrapper = mount(AiSettingsGroup, { global: { plugins } });
    await flushPromises();

    const summary = wrapper.find(".s-trans-summary");
    expect(summary.exists()).toBe(true);
    expect(summary.text()).toContain("DEEPL");
    expect(wrapper.find(".s-trans-auto-dot").text()).toBe("AUTO");
  });

  it("Track C: FontStorage shows unused font count badge and 1-click Apply to Reader button", async () => {
    const { plugins } = makePlugins();
    const ui = useUi();
    const wrapper = mount(FontStorage, { global: { plugins } });
    await flushPromises();

    expect(wrapper.find(".fs-unused-badge").text()).toBe("2");
    const applyBtns = wrapper.findAll(".fs-apply-btn");
    expect(applyBtns).toHaveLength(2);

    await applyBtns[0].trigger("click");
    expect(ui.readerFont).toBe("downloaded:f1");
    expect(wrapper.find(".fs-unused-badge").text()).toBe("1");
  });

  it("Track D: DangerZone renders alert header and confirms clearLibrary safely", async () => {
    const { plugins } = makePlugins();
    const wrapper = mount(DangerZone, {
      global: { plugins, stubs: { Teleport: true } },
    });

    expect(wrapper.find(".danger-zone-head").exists()).toBe(true);
    await wrapper.find("button.s-btn.danger").trigger("click");
    const confirmBtn = wrapper.find(".confirm-dialog button.s-btn.primary.danger");
    expect(confirmBtn.exists()).toBe(true);

    await confirmBtn.trigger("click");
    await flushPromises();
    expect(clearLibraryMock).toHaveBeenCalledTimes(1);
  });
});
