// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import i18n from "../i18n";

vi.mock("@wailsio/runtime", () => ({
  Browser: { OpenURL: vi.fn(async () => {}) },
}));

vi.mock("../api", () => ({
  coverBytes: vi.fn(async () => new Uint8Array()),
  getSetting: vi.fn(async () => null),
  setSetting: vi.fn(async () => {}),
  applyNetworkSettings: vi.fn(async () => {}),
  storageStats: vi.fn(async () => ({ bookCount: 4, chapterCount: 40, dbBytes: 102400, resourceBytes: 81920 })),
  vacuumDb: vi.fn(async () => {}),
  listInstalledFonts: vi.fn(async () => []),
  resetSettings: vi.fn(async () => {}),
  clearLibrary: vi.fn(async () => {}),
  refreshTray: vi.fn(async () => {}),
}));

import ShowcaseCover from "./ShowcaseCover.vue";
import SettingsRow from "./settings/SettingsRow.vue";
import SettingsSelect from "./settings/SettingsSelect.vue";
import SettingsSegmented from "./settings/SettingsSegmented.vue";
import SettingsToggle from "./settings/SettingsToggle.vue";
import SettingFlag from "./settings/SettingFlag.vue";
import AdvancedSection from "./settings/AdvancedSection.vue";
import AiSection from "./settings/AiSection.vue";
import AiProvidersGroup from "./settings/AiProvidersGroup.vue";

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

describe("Round 2 — Remaining Untested Components (R2-41 to R2-49)", () => {
  it("R2-41: ShowcaseCover renders cloth fallback and emits select/open", async () => {
    const { plugins } = makePlugins();
    const wrapper = mount(ShowcaseCover, {
      props: {
        book: { id: 1, title: "Dune", author: "Frank Herbert", format: "epub", hasCover: false } as any,
        index: 0,
        total: 3,
        active: true,
      },
      global: { plugins },
    });

    const btn = wrapper.find("button");
    expect(btn.classes()).toContain("active");
    await btn.trigger("click");
    expect(wrapper.emitted("select")).toHaveLength(1);
    await btn.trigger("dblclick");
    expect(wrapper.emitted("open")).toHaveLength(1);
  });

  it("R2-42 to R2-45: Settings primitives (Row, Select, Segmented, Toggle) render and emit cleanly", async () => {
    const { plugins } = makePlugins();

    const row = mount(SettingsRow, {
      props: { label: "Theme", desc: "Pick appearance" },
      slots: { default: `<span class="slot-child">OK</span>` },
      global: { plugins },
    });
    expect(row.text()).toContain("Theme");
    expect(row.text()).toContain("Pick appearance");

    const sel = mount(SettingsSelect, {
      props: {
        value: "a",
        options: [
          { value: "a", label: "Alpha" },
          { value: "b", label: "Beta" },
        ],
        ariaLabel: "Pick letter",
      },
      global: { plugins },
    });
    await sel.find("select").setValue("b");
    expect(sel.emitted("change")?.[0]).toEqual(["b"]);

    const seg = mount(SettingsSegmented, {
      props: {
        value: "grid",
        options: [
          { value: "grid", label: "Grid" },
          { value: "list", label: "List" },
        ],
      },
      global: { plugins },
    });
    await seg.findAll("button")[1].trigger("click");
    expect(seg.emitted("change")?.[0]).toEqual(["list"]);

    const tog = mount(SettingsToggle, {
      props: { checked: false, ariaLabel: "Enable feature" },
      global: { plugins },
    });
    const cb = tog.find('input[type="checkbox"]');
    expect(cb.exists()).toBe(true);
    await cb.setValue(true);
    expect(tog.emitted("change")?.[0]).toEqual([true]);
  });

  it("R2-46 to R2-49: SettingFlag, AdvancedSection, AiSection, and AiProvidersGroup mount cleanly", async () => {
    const { plugins } = makePlugins();

    const flag = mount(SettingFlag, {
      props: {
        label: "Show covers",
        desc: "Display cover art",
        settingKey: "test_flag",
        fallback: true,
      },
      global: { plugins },
    });
    expect(flag.text()).toContain("Show covers");

    const adv = mount(AdvancedSection, {
      global: { plugins, stubs: { Teleport: true } },
    });
    await flushPromises();
    expect(adv.findAll(".settings-group").length).toBeGreaterThanOrEqual(4);

    const ai = mount(AiSection, {
      global: { plugins },
    });
    await flushPromises();
    expect(ai.findAll(".settings-group").length).toBeGreaterThanOrEqual(2);

    const prov = mount(AiProvidersGroup, {
      global: { plugins },
    });
    await flushPromises();
    expect(prov.find(".ai-prov-add").exists()).toBe(true);
  });
});
