// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { defineComponent, ref } from "vue";
import { mount } from "@vue/test-utils";
import { useEscapeKey } from "./useEscapeKey";

describe("useEscapeKey", () => {
  it("invokes handler on Escape in capture phase and stops propagation", () => {
    const onEscape = vi.fn();
    const bubbleSpy = vi.fn();
    window.addEventListener("keydown", bubbleSpy);

    const Comp = defineComponent({
      setup() {
        useEscapeKey(onEscape);
        return () => null;
      },
    });

    const wrapper = mount(Comp);
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(onEscape).not.toHaveBeenCalled();

    bubbleSpy.mockClear();
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(onEscape).toHaveBeenCalledTimes(1);
    expect(bubbleSpy).not.toHaveBeenCalled();

    wrapper.unmount();
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(onEscape).toHaveBeenCalledTimes(1);

    window.removeEventListener("keydown", bubbleSpy);
  });

  it("respects reactive enabled getter/ref", () => {
    const onEscape = vi.fn();
    const enabled = ref(false);

    const Comp = defineComponent({
      setup() {
        useEscapeKey(onEscape, enabled);
        return () => null;
      },
    });

    const wrapper = mount(Comp);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(onEscape).not.toHaveBeenCalled();

    enabled.value = true;
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(onEscape).toHaveBeenCalledTimes(1);

    wrapper.unmount();
  });
});
