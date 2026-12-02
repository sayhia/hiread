import { describe, it, expect } from "vitest";
import { isMac, modKey, modCombo } from "./platform";

describe("platform helpers", () => {
  it("formats modifier combinations consistently with detected platform", () => {
    expect(typeof isMac).toBe("boolean");
    expect(modKey).toBe(isMac ? "⌘" : "Ctrl");
    expect(modCombo("K")).toBe(isMac ? "⌘K" : "Ctrl+K");
    expect(modCombo(",")).toBe(isMac ? "⌘," : "Ctrl+,");
  });
});
