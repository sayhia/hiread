// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import {
  safeClear,
  safeGet,
  safeKeys,
  safeRemove,
  safeSessionGet,
  safeSessionSet,
  safeSet,
} from "./storage";

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("lib/storage safe wrappers", () => {
  it("reads, writes, lists, removes, and clears localStorage & sessionStorage cleanly", () => {
    expect(safeGet("k1")).toBeNull();
    expect(safeSet("k1", "v1")).toBe(true);
    expect(safeGet("k1")).toBe("v1");
    expect(safeKeys()).toContain("k1");
    expect(safeRemove("k1")).toBe(true);
    expect(safeGet("k1")).toBeNull();
    safeSet("k2", "v2");
    expect(safeClear()).toBe(true);
    expect(safeGet("k2")).toBeNull();

    expect(safeSessionGet("s1")).toBeNull();
    expect(safeSessionSet("s1", "sv1")).toBe(true);
    expect(safeSessionGet("s1")).toBe("sv1");
  });

  it("degrades gracefully without throwing when storage throws SecurityError", () => {
    const throwingStorage = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => {
        throw new Error("SecurityError");
      },
      clear: () => {
        throw new Error("SecurityError");
      },
    };
    vi.stubGlobal("localStorage", throwingStorage);
    vi.stubGlobal("sessionStorage", throwingStorage);

    expect(safeGet("any")).toBeNull();
    expect(safeSet("any", "1")).toBe(false);
    expect(safeRemove("any")).toBe(false);
    expect(safeClear()).toBe(false);
    expect(safeSessionGet("any")).toBeNull();
    expect(safeSessionSet("any", "1")).toBe(false);
  });
});
