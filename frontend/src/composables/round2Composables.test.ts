// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { defineComponent, nextTick, ref } from "vue";
import { mount } from "@vue/test-utils";
import { useDismiss } from "./useDismiss";
import { useMenuKeyboard } from "./useMenuKeyboard";
import { useFocusTrap } from "./useFocusTrap";

describe("Round 2 — Core Composables Coverage (R2-11, R2-12, R2-50)", () => {
  it("R2-11: useDismiss fires on Escape and outside mousedown after mount tick", async () => {
    const onDismiss = vi.fn();
    const Comp = defineComponent({
      setup() {
        const el = ref<HTMLElement>();
        useDismiss(el, onDismiss);
        return { el };
      },
      template: `<div ref="el"><button type="button">Inside</button></div>`,
    });

    const wrapper = mount(Comp, { attachTo: document.body });
    // useDismiss defers listener registration by setTimeout(0)
    await new Promise((r) => setTimeout(r, 10));

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);

    document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    expect(onDismiss).toHaveBeenCalledTimes(2);
    wrapper.unmount();
  });

  it("R2-12: useMenuKeyboard wraps focus across ArrowDown, ArrowUp, Home, and End", async () => {
    const Comp = defineComponent({
      setup() {
        const el = ref<HTMLElement>();
        const onKeyDown = useMenuKeyboard(el);
        return { el, onKeyDown };
      },
      template: `<div ref="el" role="menu" @keydown="onKeyDown">
        <button type="button" role="menuitem" id="m1">One</button>
        <button type="button" role="menuitem" id="m2">Two</button>
        <button type="button" role="menuitem" id="m3">Three</button>
      </div>`,
    });

    const wrapper = mount(Comp, { attachTo: document.body });
    const btns = wrapper.findAll("button");
    btns[0].element.focus();

    await wrapper.trigger("keydown", { key: "ArrowDown" });
    expect(document.activeElement).toBe(btns[1].element);

    await wrapper.trigger("keydown", { key: "End" });
    expect(document.activeElement).toBe(btns[2].element);

    await wrapper.trigger("keydown", { key: "ArrowDown" });
    expect(document.activeElement).toBe(btns[0].element);

    await wrapper.trigger("keydown", { key: "ArrowUp" });
    expect(document.activeElement).toBe(btns[2].element);

    await wrapper.trigger("keydown", { key: "Home" });
    expect(document.activeElement).toBe(btns[0].element);
    wrapper.unmount();
  });

  it("R2-50: useFocusTrap wraps Tab and Shift+Tab inside the dialog container", async () => {
    const Comp = defineComponent({
      setup() {
        const el = ref<HTMLElement>();
        useFocusTrap(el, true, { autoFocus: false });
        return { el };
      },
      template: `<div ref="el" role="dialog">
        <button type="button" id="first">First</button>
        <button type="button" id="last">Last</button>
      </div>`,
    });

    const wrapper = mount(Comp, { attachTo: document.body });
    await nextTick();
    const first = wrapper.find("#first").element as HTMLButtonElement;
    const last = wrapper.find("#last").element as HTMLButtonElement;
    const fakeRects = [{ width: 20, height: 20 } as DOMRect] as unknown as DOMRectList;
    first.getClientRects = () => fakeRects;
    last.getClientRects = () => fakeRects;

    last.focus();
    wrapper.element.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", cancelable: true }));
    expect(document.activeElement).toBe(first);

    first.focus();
    wrapper.element.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, cancelable: true }));
    expect(document.activeElement).toBe(last);
    wrapper.unmount();
  });
});
