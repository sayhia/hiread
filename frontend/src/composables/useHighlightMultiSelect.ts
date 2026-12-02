import { computed, ref, type Ref } from "vue";
import type { HighlightWithContext } from "../types";

/**
 * Gmail-style multi-select state over the visible highlights list, supporting
 * shift-click range sweeps and single-click toggles once active.
 */
export function useHighlightMultiSelect(flatVisible: Ref<HighlightWithContext[]>) {
  const checked = ref<Set<number>>(new Set());
  const isSelecting = computed(() => checked.value.size > 0);
  let lastToggledId: number | null = null;

  function clearChecks(): void {
    if (checked.value.size > 0) checked.value = new Set();
    lastToggledId = null;
  }

  function pruneDeleted(ids: Set<number>): void {
    let changed = false;
    const next = new Set(checked.value);
    for (const id of ids) {
      if (next.delete(id)) changed = true;
    }
    if (!changed) return;
    checked.value = next;
    if (next.size === 0) lastToggledId = null;
  }

  function toggleCheck(h: HighlightWithContext, ev: MouseEvent | KeyboardEvent): void {
    const next = new Set(checked.value);
    if (ev.shiftKey && lastToggledId != null && lastToggledId !== h.id) {
      const list = flatVisible.value;
      const a = list.findIndex((x) => x.id === lastToggledId);
      const b = list.findIndex((x) => x.id === h.id);
      if (a >= 0 && b >= 0) {
        const on = next.has(lastToggledId);
        for (let i = Math.min(a, b); i <= Math.max(a, b); i++) {
          if (on) next.add(list[i].id);
          else next.delete(list[i].id);
        }
        checked.value = next;
        lastToggledId = h.id;
        return;
      }
    }
    if (next.has(h.id)) next.delete(h.id);
    else next.add(h.id);
    checked.value = next;
    lastToggledId = next.size === 0 ? null : h.id;
  }

  function selectAllVisible(): void {
    checked.value = new Set(flatVisible.value.map((h) => h.id));
  }

  return {
    checked,
    isSelecting,
    clearChecks,
    pruneDeleted,
    toggleCheck,
    selectAllVisible,
  };
}
