// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { ref } from "vue";
import { useHighlightMultiSelect } from "./useHighlightMultiSelect";
import type { HighlightWithContext } from "../types";

const makeHl = (id: number): HighlightWithContext =>
  ({
    id,
    bookId: 1,
    bookTitle: "Book",
    chapterIndex: 0,
    chapterTitle: "Ch 1",
    quote: `Quote ${id}`,
    note: "",
    color: "yellow",
    createdAt: "2026-01-01",
  }) as unknown as HighlightWithContext;

describe("useHighlightMultiSelect", () => {
  it("supports toggle, shift-click range sweep, select all, prune, and clear", () => {
    const list = ref([makeHl(1), makeHl(2), makeHl(3), makeHl(4)]);
    const ms = useHighlightMultiSelect(list);

    expect(ms.isSelecting.value).toBe(false);
    ms.toggleCheck(list.value[0], new MouseEvent("click"));
    expect(ms.isSelecting.value).toBe(true);
    expect([...ms.checked.value]).toEqual([1]);

    // Shift-click on item 3 sweeps 1..3
    ms.toggleCheck(list.value[2], new MouseEvent("click", { shiftKey: true }));
    expect([...ms.checked.value].sort()).toEqual([1, 2, 3]);

    // Prune deleted item 2
    ms.pruneDeleted(new Set([2]));
    expect([...ms.checked.value].sort()).toEqual([1, 3]);

    // Select all visible
    ms.selectAllVisible();
    expect(ms.checked.value.size).toBe(4);

    // Clear checks
    ms.clearChecks();
    expect(ms.isSelecting.value).toBe(false);
    expect(ms.checked.value.size).toBe(0);
  });
});
