import { describe, expect, it } from "vitest";
import {
  bookBindingTone,
  bookInitials,
  estimateChapterMinutes,
  estimateMinutesLeft,
  formatFileSize,
} from "./bookMeta";

describe("lib/bookMeta", () => {
  it("resolves deterministic cloth binding tones by format and fallback seed", () => {
    expect(bookBindingTone({ id: 1, format: "epub", title: "Dune" })).toBe("forest");
    expect(bookBindingTone({ id: 2, format: "pdf", title: "Paper" })).toBe("slate");
    // Multiples of 3 use deterministic seed across all 6 tones
    const tone3 = bookBindingTone({ id: 3, format: "epub", title: "Walden" });
    expect(["forest", "indigo", "espresso", "slate", "ochre", "plum"]).toContain(tone3);
  });

  it("extracts CJK and Latin initials cleanly", () => {
    expect(bookInitials("三体")).toBe("三体");
    expect(bookInitials("红楼梦全集")).toBe("红楼");
    expect(bookInitials("The Great Gatsby")).toBe("TG");
    expect(bookInitials("   ")).toBe("?");
  });

  it("estimates remaining reading minutes and chapter minutes with sensible floors", () => {
    expect(estimateMinutesLeft(0, 0)).toBe(0);
    expect(estimateMinutesLeft(3000, 0)).toBe(10);
    expect(estimateMinutesLeft(3000, 0.5)).toBe(5);
    expect(estimateMinutesLeft(100, 0.99)).toBe(1);
    expect(estimateChapterMinutes(0)).toBe(0);
    expect(estimateChapterMinutes(900)).toBe(3);
  });

  it("formats file sizes into KB and MB", () => {
    expect(formatFileSize(0)).toBe("0 KB");
    expect(formatFileSize(500)).toBe("1 KB");
    expect(formatFileSize(2048)).toBe("2 KB");
    expect(formatFileSize(2.5 * 1024 * 1024)).toBe("2.5 MB");
  });
});
