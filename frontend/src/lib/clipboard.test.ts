// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { copyText } from "./clipboard";

describe("copyText", () => {
  const origClipboard = navigator.clipboard;
  const origExec = document.execCommand;

  afterEach(() => {
    Object.defineProperty(navigator, "clipboard", { value: origClipboard, configurable: true });
    document.execCommand = origExec;
  });

  it("returns false for empty text", async () => {
    expect(await copyText("")).toBe(false);
  });

  it("uses navigator.clipboard.writeText when available", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    expect(await copyText("hello")).toBe(true);
    expect(writeText).toHaveBeenCalledWith("hello");
  });

  it("falls back to document.execCommand when clipboard API rejects", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
      configurable: true,
    });
    document.execCommand = vi.fn().mockReturnValue(true);
    expect(await copyText("fallback text")).toBe(true);
    expect(document.execCommand).toHaveBeenCalledWith("copy");
  });

  it("returns false when both clipboard API and fallback fail", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
      configurable: true,
    });
    document.execCommand = vi.fn().mockReturnValue(false);
    expect(await copyText("fail")).toBe(false);
  });
});
