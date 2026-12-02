// Regression tests for the 50-Round Optimization Suite V5 across
// ShortcutsSection, Sidebar, and AboutSection.
//
// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createI18n } from "vue-i18n";
import { Browser } from "@wailsio/runtime";
import en from "../locales/en.json";
import type { Collection, Tag } from "../types";

const COLLECTIONS: Collection[] = [
  { id: 1, name: "Philosophy", position: 0, bookCount: 3 },
  { id: 2, name: "Systems", position: 1, bookCount: 2 },
  { id: 3, name: "History", position: 2, bookCount: 1 },
];

const TAGS: Tag[] = [
  { id: 10, name: "deep-work", color: "blue", position: 0, bookCount: 2 },
  { id: 11, name: "design", color: "green", position: 1, bookCount: 1 },
  { id: 12, name: "essays", color: "yellow", position: 2, bookCount: 1 },
];

vi.mock("../api", () => ({
  libraryCounts: vi.fn(async () => ({
    all: 10,
    reading: 2,
    favorite: 3,
    finished: 4,
    highlights: 8,
  })),
  listCollections: vi.fn(async () => COLLECTIONS),
  listTags: vi.fn(async () => TAGS),
  appInfo: vi.fn(async () => ({ version: "1.4.0", os: "darwin", arch: "arm64" })),
  storageStats: vi.fn(async () => ({ dbBytes: 3_145_728, bookCount: 10, chapterCount: 120 })),
  checkForUpdate: vi.fn(async () => ({ hasUpdate: false, latest: "1.4.0", releaseUrl: "" })),
  setSetting: vi.fn(async () => {}),
  getSetting: vi.fn(async () => null),
  toggleFullscreen: vi.fn(async () => false),
}));

vi.mock("@wailsio/runtime", () => ({
  Events: { On: () => () => {} },
  Browser: { OpenURL: vi.fn(async () => {}) },
}));

const i18n = createI18n({ legacy: false, locale: "en", messages: { en } });

function makePlugins() {
  const pinia = createPinia();
  setActivePinia(pinia);
  const vueQuery: [typeof VueQueryPlugin, Record<string, unknown>] = [
    VueQueryPlugin,
    { queryClient: new QueryClient() },
  ];
  return [pinia, vueQuery, i18n];
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  document.body.innerHTML = "";
});

describe("50-Round Optimization Suite V5", () => {
  it("lists 1/2/3 view shortcuts and live filter match count in ShortcutsSection", async () => {
    const ShortcutsSection = (await import("./settings/ShortcutsSection.vue")).default;
    const wrapper = mount(ShortcutsSection, { global: { plugins: makePlugins() } });
    await flushPromises();

    expect(wrapper.text()).toContain("Reading Stats");
    const input = wrapper.find(".s-shortcuts-search input");
    await input.setValue("Reading Stats");
    await flushPromises();

    expect(wrapper.find(".s-shortcuts-match-count").text()).toMatch(/^1 \/ \d+$/);
    wrapper.unmount();
  });

  it("shows shelves/tags quick filter when >= 6 items and completion progress bar in Sidebar", async () => {
    const Sidebar = (await import("./Sidebar.vue")).default;
    const wrapper = mount(Sidebar, { global: { plugins: makePlugins() } });
    await flushPromises();

    // Completion progress bar & percentage (4/10 = 40%)
    expect(wrapper.find(".sidebar-stats-progress-fill").attributes("style")).toContain("40%");

    // Quick filter input appears because 3 collections + 3 tags = 6
    const filterInput = wrapper.find(".sb-filter-input");
    expect(filterInput.exists()).toBe(true);
    await filterInput.setValue("Systems");
    await flushPromises();

    const labels = wrapper.findAll(".sidebar-scroll .sb-label").map((el) => el.text());
    expect(labels).toContain("Systems");
    expect(labels).not.toContain("Philosophy");
    expect(labels).not.toContain("design");
    wrapper.unmount();
  });

  it("renders local library storage telemetry and includes it in diagnostics from AboutSection", async () => {
    const writeText = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

    const AboutSection = (await import("./settings/AboutSection.vue")).default;
    const wrapper = mount(AboutSection, { global: { plugins: makePlugins() } });
    await flushPromises();

    const tel = wrapper.find(".about-telemetry");
    expect(tel.exists()).toBe(true);
    expect(tel.text()).toContain("10 books · 120 chapters");

    await wrapper.find(".version-chip").trigger("click");
    await flushPromises();
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("books=10"));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("chapters=120"));
    wrapper.unmount();
  });

  it("opens the canonical repository from AboutSection", async () => {
    const AboutSection = (await import("./settings/AboutSection.vue")).default;
    const wrapper = mount(AboutSection, { global: { plugins: makePlugins() } });
    await flushPromises();

    const github = wrapper.findAll(".about-btn").find((button) => button.text() === "GitHub");
    expect(github).toBeDefined();
    await github!.trigger("click");
    expect(Browser.OpenURL).toHaveBeenCalledWith("https://github.com/sayhia/hiread");
    wrapper.unmount();
  });
});
