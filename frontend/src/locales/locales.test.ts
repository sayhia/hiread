import { describe, it, expect } from "vitest";
import zh from "./zh.json";
import en from "./en.json";
import ja from "./ja.json";

function flatten(obj: Record<string, unknown>, prefix = ""): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      Object.assign(out, flatten(v as Record<string, unknown>, path));
    } else {
      out[path] = v;
    }
  }
  return out;
}

function placeholders(val: unknown): string {
  if (typeof val !== "string") return "";
  return [...val.matchAll(/\{(\w+)\}/g)]
    .map((m) => m[1])
    .sort()
    .join(",");
}

describe("locale parity", () => {
  const maps = {
    zh: flatten(zh),
    en: flatten(en),
    ja: flatten(ja),
  };

  it("has identical key sets across zh, en, and ja", () => {
    const enKeys = Object.keys(maps.en).sort();
    expect(Object.keys(maps.zh).sort()).toEqual(enKeys);
    expect(Object.keys(maps.ja).sort()).toEqual(enKeys);
  });

  it("keeps identical interpolation placeholders across all languages", () => {
    const mismatches: string[] = [];
    for (const key of Object.keys(maps.en)) {
      const base = placeholders(maps.en[key]);
      for (const lang of ["zh", "ja"] as const) {
        const got = placeholders(maps[lang][key]);
        if (got !== base) mismatches.push(`${key} (${lang}: "${got}" vs en: "${base}")`);
      }
    }
    expect(mismatches).toEqual([]);
  });
});
