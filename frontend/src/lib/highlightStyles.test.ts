// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import {
  getHighlightStyle,
  setHighlightStyle,
  getLastHighlightStyle,
  setLastHighlightStyle,
} from "./highlightStyles";

describe("highlightStyles", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("defaults to fill and persists per-highlight styles", () => {
    expect(getHighlightStyle(10)).toBe("fill");
    expect(getLastHighlightStyle()).toBe("fill");

    setHighlightStyle(10, "wavy");
    expect(getHighlightStyle(10)).toBe("wavy");
    expect(getLastHighlightStyle()).toBe("wavy");

    // Resetting to fill removes the per-id override cleanly
    setHighlightStyle(10, "fill");
    expect(getHighlightStyle(10)).toBe("fill");
    expect(getLastHighlightStyle()).toBe("fill");
  });

  it("ignores invalid highlight IDs and recovers from corrupt storage", () => {
    setHighlightStyle(0, "underline");
    setHighlightStyle(-5, "strike");
    expect(getHighlightStyle(0)).toBe("fill");
    expect(getHighlightStyle(-5)).toBe("fill");

    localStorage.setItem("hiread.hlStyles", "{broken json");
    expect(getHighlightStyle(42)).toBe("fill");

    setLastHighlightStyle("underline");
    expect(getLastHighlightStyle()).toBe("underline");
  });
});
