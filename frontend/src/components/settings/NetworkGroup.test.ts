// The timeout commit is a real save, unlike the proxy field above it: it writes
// the setting and re-applies the HTTP client. A failure there used to vanish
// with no feedback while the slider kept its new value.
//
// @vitest-environment jsdom

import { describe, it, expect, beforeEach, vi } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { createI18n } from "vue-i18n";
import en from "../../locales/en.json";
import * as api from "../../api";
import * as toasts from "../../stores/toasts";

vi.mock("../../api", () => ({
  getSetting: vi.fn(async () => null),
  setSetting: vi.fn(async () => {}),
  applyNetworkSettings: vi.fn(async () => {}),
}));
vi.mock("../../stores/toasts", () => ({
  reportError: vi.fn(),
  toast: { show: vi.fn(), error: vi.fn() },
}));

const i18n = createI18n({ legacy: false, locale: "en", messages: { en } });

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
  document.body.innerHTML = "";
  vi.mocked(api.getSetting).mockReset().mockResolvedValue(null);
  vi.mocked(api.setSetting).mockReset().mockResolvedValue(undefined);
  vi.mocked(api.applyNetworkSettings).mockReset().mockResolvedValue(undefined);
  vi.mocked(toasts.reportError).mockClear();
});

async function mountGroup() {
  const NetworkGroup = (await import("./NetworkGroup.vue")).default;
  const wrapper = mount(NetworkGroup, {
    global: {
      plugins: [createPinia(), i18n],
      stubs: { SettingsSlider: true, SettingsSelect: true },
    },
    attachTo: document.body,
  });
  await flushPromises();
  return wrapper;
}

describe("network timeout commit", () => {
  it("reports a failed save instead of swallowing it", async () => {
    const err = new Error("write failed");
    vi.mocked(api.setSetting).mockRejectedValueOnce(err);
    const wrapper = await mountGroup();
    await wrapper.findAll(".s-net-preset-btn")[0].trigger("click");
    await flushPromises();
    expect(toasts.reportError).toHaveBeenCalledWith(err);
    wrapper.unmount();
  });

  it("applies network settings and stays quiet on success", async () => {
    const wrapper = await mountGroup();
    await wrapper.findAll(".s-net-preset-btn")[0].trigger("click");
    await flushPromises();
    expect(api.applyNetworkSettings).toHaveBeenCalledTimes(1);
    expect(toasts.reportError).not.toHaveBeenCalled();
    wrapper.unmount();
  });
});
