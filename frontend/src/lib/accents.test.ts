import { describe, it, expect } from "vitest";
import { ACCENTS, customPalette, resolveAccent } from "./accents";

describe("accents", () => {
  it("exposes all 8 curated accent presets with light and dark tokens", () => {
    expect(Object.keys(ACCENTS)).toEqual([
      "azure",
      "cyan",
      "emerald",
      "indigo",
      "violet",
      "slate",
      "amber",
      "vermilion",
    ]);
    for (const p of Object.values(ACCENTS)) {
      expect(p.accent).toContain("oklch(");
      expect(p.dAccent).toContain("oklch(");
    }
  });

  it("derives relative-color custom palettes from hex", () => {
    const p = customPalette("#2563eb");
    expect(p.accent).toBe("#2563eb");
    expect(p.soft).toContain("oklch(from #2563eb");
    expect(p.dAccent).toContain("oklch(from #2563eb");
  });

  it("resolves known presets, custom hex, and falls back to azure for unknown keys", () => {
    expect(resolveAccent("vermilion", "#000")).toBe(ACCENTS.vermilion);
    expect(resolveAccent("custom", "#123456").accent).toBe("#123456");
    expect(resolveAccent("unknown-key", "#000")).toBe(ACCENTS.azure);
  });
});
