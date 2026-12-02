import { describe, it, expect } from "vitest";
import { TAG_PALETTE, tagColor } from "./tagColors";
import { HIGHLIGHT_COLORS, highlightBg, highlightSwatch } from "./highlightColors";
import { pendingBookDeletes, pendingCollectionDeletes, pendingTagDeletes } from "./pendingDeletes";

describe("tagColors & highlightColors & pendingDeletes", () => {
  it("resolves known tag colors and falls back to clay", () => {
    expect(tagColor("indigo")).toBe(TAG_PALETTE.indigo);
    expect(tagColor("nonexistent")).toBe(TAG_PALETTE.clay);
  });

  it("resolves highlight bg and swatch with yellow fallback", () => {
    expect(HIGHLIGHT_COLORS.length).toBe(5);
    expect(highlightBg("blue")).toBe(HIGHLIGHT_COLORS.find((c) => c.key === "blue")!.bg);
    expect(highlightSwatch("purple")).toBe(HIGHLIGHT_COLORS.find((c) => c.key === "purple")!.swatch);
    expect(highlightBg("unknown")).toBe(HIGHLIGHT_COLORS[0].bg);
    expect(highlightSwatch("unknown")).toBe(HIGHLIGHT_COLORS[0].swatch);
  });

  it("tracks pending delete sets independently", () => {
    pendingBookDeletes.add(101);
    pendingCollectionDeletes.add(202);
    pendingTagDeletes.add(303);
    expect(pendingBookDeletes.has(101)).toBe(true);
    expect(pendingCollectionDeletes.has(202)).toBe(true);
    expect(pendingTagDeletes.has(303)).toBe(true);
    pendingBookDeletes.delete(101);
    pendingCollectionDeletes.delete(202);
    pendingTagDeletes.delete(303);
    expect(pendingBookDeletes.size).toBe(0);
  });
});
