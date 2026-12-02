// @vitest-environment jsdom
import { describe, expect, it, beforeEach } from "vitest";
import { HIGHLIGHT_COLORS, highlightBg, highlightSwatch } from "./highlightColors";
import {
  HIGHLIGHT_STYLES,
  getHighlightStyle,
  getLastHighlightStyle,
  setHighlightStyle,
  setLastHighlightStyle,
} from "./highlightStyles";

beforeEach(() => {
  localStorage.clear();
});

describe("lib/highlightColors & lib/highlightStyles", () => {
  it("resolves known highlight colors and falls back to yellow", () => {
    expect(HIGHLIGHT_COLORS.length).toBe(5);
    expect(highlightBg("blue")).toBe(HIGHLIGHT_COLORS[2].bg);
    expect(highlightSwatch("purple")).toBe(HIGHLIGHT_COLORS[4].swatch);
    expect(highlightBg("unknown-key")).toBe(HIGHLIGHT_COLORS[0].bg);
    expect(highlightSwatch("unknown-key")).toBe(HIGHLIGHT_COLORS[0].swatch);
  });

  it("persists per-highlight styles and last selected style with clean default reset", () => {
    expect(HIGHLIGHT_STYLES).toEqual(["fill", "underline", "wavy", "strike"]);
    expect(getLastHighlightStyle()).toBe("fill");
    expect(getHighlightStyle(42)).toBe("fill");

    setLastHighlightStyle("wavy");
    expect(getLastHighlightStyle()).toBe("wavy");

    setHighlightStyle(42, "underline");
    expect(getHighlightStyle(42)).toBe("underline");
    expect(getLastHighlightStyle()).toBe("underline");

    // Setting back to fill removes redundant entry from map
    setHighlightStyle(42, "fill");
    expect(getHighlightStyle(42)).toBe("fill");
  });
});
