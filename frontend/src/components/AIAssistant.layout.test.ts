// Structure assertions for the 2026 assistant restyle: the conversation must
// render as a user bubble on the right and an assistant bubble with an avatar
// on the left. Pixel-level review needs a real browser (B-002: no headless
// browser / Lighthouse / axe here).
//
// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createI18n } from "vue-i18n";
import en from "../locales/en.json";

// Every export the app touches at module load must exist; i18n.ts calls
// setSetting/refreshTray before any test body runs.
vi.mock("../api", () => {
  const stream = () => {
    const p: any = Promise.resolve();
    p.cancel = () => {};
    return p;
  };
  return {
    libraryCounts: vi.fn(async () => ({})),
    listCollections: vi.fn(async () => []),
    listTags: vi.fn(async () => []),
    listBooks: vi.fn(async () => []),
    listAllHighlights: vi.fn(async () => []),
    listBookHighlights: vi.fn(async () => []),
    listBookmarks: vi.fn(async () => []),
    searchHighlights: vi.fn(async () => []),
    searchLibrary: vi.fn(async () => []),
    listInstalledFonts: vi.fn(async () => []),
    getSetting: vi.fn(async () => null),
    setSetting: vi.fn(async () => {}),
    refreshTray: vi.fn(async () => {}),
    setBookFlag: vi.fn(async () => {}),
    aiChat: vi.fn(stream),
    aiAsk: vi.fn(stream),
  };
});
vi.mock("@wailsio/runtime", () => ({ Events: { On: () => () => {} }, Browser: { OpenURL: vi.fn() } }));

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

Element.prototype.scrollIntoView = () => {};

// The dialog teleports to <body>, so assertions read from the document rather
// than the wrapper's own tree (the existing tests do the same).
beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = "";
});

async function mountAssistant(props: Record<string, unknown>) {
  const AIAssistant = (await import("./AIAssistant.vue")).default;
  const wrapper = mount(AIAssistant, {
    props,
    global: { plugins: makePlugins() },
    attachTo: document.body,
  });
  await flushPromises();
  return wrapper;
}

describe("assistant bubble layout", () => {
  it("renders a user bubble and an assistant bubble with an avatar", async () => {
    const w = await mountAssistant({ initialMode: "chat", initialPrompt: "What is calm software?" });

    const q = document.body.querySelector(".ai-turn-q");
    expect(q).not.toBeNull();
    expect(q!.querySelector(".ai-asst-q")!.textContent).toContain("What is calm software?");

    const a = document.body.querySelector(".ai-turn-a");
    expect(a).not.toBeNull();
    expect(a!.querySelector(".ai-avatar")!.getAttribute("aria-hidden")).toBe("true");
    expect(a!.querySelector(".ai-turn-a-body")).not.toBeNull();

    w.unmount();
  });

  it("renders a long answer in full instead of clipping it", async () => {
    const api = await import("../api");
    const long = "The quiet craft of calm software keeps the page breathing. ".repeat(80);
    (api.aiChat as unknown as { mockImplementationOnce: (fn: unknown) => void }).mockImplementationOnce(
      (_q: string, _h: unknown, onToken: (e: { type: string; data: string }) => void) => {
        onToken({ type: "delta", data: long });
        const p: any = Promise.resolve();
        p.cancel = () => {};
        return p;
      },
    );
    const w = await mountAssistant({ initialMode: "chat", initialPrompt: "Summarise this book" });
    const prose = document.body.querySelector(".ai-prose");
    expect(prose).not.toBeNull();
    // A clipped bubble would stop short of the full text; the DOM must hold it.
    expect((prose!.textContent ?? "").length).toBeGreaterThan(long.length * 0.95);
    w.unmount();
  });

  it("keeps the empty state as a set of numbered preset cards", async () => {
    const w = await mountAssistant({ initialMode: "chat" });
    expect(document.body.querySelector(".ai-asst-empty")).not.toBeNull();
    expect(document.body.querySelectorAll(".ai-asst-preset").length).toBeGreaterThan(1);
    expect(document.body.querySelector(".ai-asst-preset-num")).not.toBeNull();
    w.unmount();
  });
});
