// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

vi.mock("../api", () => ({
  setSetting: vi.fn(async () => {}),
  refreshTray: vi.fn(async () => {}),
}));

import { TAG_PALETTE, tagColor } from "./tagColors";
import { fullDate, relTime } from "./time";

describe("lib/tagColors & lib/time", () => {
  it("resolves known tag colors and falls back to clay", () => {
    expect(tagColor("amber")).toBe(TAG_PALETTE.amber);
    expect(tagColor("indigo")).toBe(TAG_PALETTE.indigo);
    expect(tagColor("nonexistent")).toBe(TAG_PALETTE.clay);
  });

  it("formats relative timestamps and long-form dates safely", () => {
    expect(relTime(null)).toBe("");
    expect(relTime("not-a-date")).toBe("");
    expect(fullDate(null)).toBe("");
    expect(fullDate("invalid")).toBe("");

    const justNow = new Date(Date.now() - 10_000).toISOString();
    expect(relTime(justNow).length).toBeGreaterThan(0);

    const twoHoursAgo = new Date(Date.now() - 2 * 3600_000).toISOString();
    expect(relTime(twoHoursAgo)).toContain("2");

    const oldDate = fullDate("2024-05-15T12:00:00Z");
    expect(oldDate).toContain("2024");
  });
});
