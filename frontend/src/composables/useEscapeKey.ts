import { onBeforeUnmount, onMounted, toValue, type MaybeRefOrGetter } from "vue";

/**
 * Registers a capture-phase Escape key handler on `window` while mounted.
 * Capture phase guarantees nested modals and popovers intercept Escape before
 * background global shortcuts or outer overlays.
 */
export function useEscapeKey(
  onEscape: () => void,
  enabled: MaybeRefOrGetter<boolean> = true,
): void {
  function onKey(e: KeyboardEvent) {
    if (e.key !== "Escape" || !toValue(enabled)) return;
    e.stopPropagation();
    onEscape();
  }

  onMounted(() => window.addEventListener("keydown", onKey, true));
  onBeforeUnmount(() => window.removeEventListener("keydown", onKey, true));
}
