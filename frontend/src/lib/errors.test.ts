// @vitest-environment jsdom

import { describe, it, expect, beforeEach } from "vitest";
import i18n from "../i18n";
import { errorText } from "./errors";

beforeEach(() => {
  (i18n.global.locale as unknown as { value: string }).value = "en";
});

describe("errorText", () => {
  it("resolves top-level coded errors and interpolates detail", () => {
    const msg = errorText({ code: "noAiKey" });
    expect(msg).toContain("AI");
  });

  it("unwraps Wails RuntimeError cause", () => {
    const msg = errorText({
      message: "runtime error",
      cause: { code: "networkForbidden", detail: "HTTP 403 at example.com" },
    });
    expect(msg).toContain("example.com");
    expect(msg).toContain("403");
  });

  it("falls back to detail or code for unknown codes", () => {
    expect(errorText({ code: "unmappedCode", detail: "something broke" })).toBe("something broke");
    expect(errorText({ code: "unmappedCode" })).toBe("unmappedCode");
  });

  it("handles Error, string, and unknown values", () => {
    expect(errorText(new Error("boom"))).toBe("boom");
    expect(errorText("plain text")).toBe("plain text");
    expect(errorText(null)).toBeTruthy();
  });
});
