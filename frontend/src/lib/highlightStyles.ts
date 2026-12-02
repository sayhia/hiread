// Per-highlight visual mark styles (inspired by Shiguang Reader):
// fill (soft background tint), underline, wavy underline, and strikethrough.
// Stored cleanly in localStorage so style customization works instantaneously
// across sessions without requiring a Go/SQLite schema migration.

import { safeGet, safeSet } from "./storage";

export const HIGHLIGHT_STYLES = ["fill", "underline", "wavy", "strike"] as const;
export type HighlightStyle = (typeof HIGHLIGHT_STYLES)[number];

const MAP_KEY = "hiread.hlStyles";
const LAST_KEY = "hiread.hlLastStyle";

function readMap(): Record<string, HighlightStyle> {
  const raw = safeGet(MAP_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, string>;
    const out: Record<string, HighlightStyle> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if ((HIGHLIGHT_STYLES as readonly string[]).includes(v)) {
        out[k] = v as HighlightStyle;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function getLastHighlightStyle(): HighlightStyle {
  const v = safeGet(LAST_KEY);
  if (v && (HIGHLIGHT_STYLES as readonly string[]).includes(v)) {
    return v as HighlightStyle;
  }
  return "fill";
}

export function setLastHighlightStyle(style: HighlightStyle): void {
  safeSet(LAST_KEY, style);
}

export function getHighlightStyle(id: number): HighlightStyle {
  if (!Number.isFinite(id) || id <= 0) return "fill";
  const map = readMap();
  return map[String(id)] ?? "fill";
}

export function setHighlightStyle(id: number, style: HighlightStyle): void {
  setLastHighlightStyle(style);
  if (!Number.isFinite(id) || id <= 0) return;
  const map = readMap();
  if (style === "fill") delete map[String(id)];
  else map[String(id)] = style;
  safeSet(MAP_KEY, JSON.stringify(map));
}
