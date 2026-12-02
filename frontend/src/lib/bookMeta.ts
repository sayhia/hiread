import type { Book } from "../types";

export type BindingTone = "forest" | "indigo" | "espresso" | "slate" | "ochre" | "plum";

const BINDING_BY_FORMAT: Record<string, BindingTone> = {
  epub: "forest",
  pdf: "slate",
  mobi: "ochre",
  txt: "espresso",
  md: "indigo",
};

const FALLBACK_TONES: BindingTone[] = ["forest", "indigo", "espresso", "slate", "ochre", "plum"];

/** Pick a deterministic cloth-binding colour tone for a book cover fallback. */
export function bookBindingTone(book: Pick<Book, "id" | "format" | "title">): BindingTone {
  const fmt = book.format?.toLowerCase();
  if (fmt && fmt in BINDING_BY_FORMAT && book.id % 3 !== 0) {
    return BINDING_BY_FORMAT[fmt];
  }
  const seed = Math.abs((book.id || 1) + (book.title?.charCodeAt(0) ?? 0));
  return FALLBACK_TONES[seed % FALLBACK_TONES.length];
}

/** Initials shown on coverless books; CJK uses first 2 chars, Latin uses 2 word initials. */
export function bookInitials(title: string): string {
  const clean = title.trim();
  if (!clean) return "?";
  if (/[一-鿿぀-ヿ가-힯]/.test(clean[0])) {
    return clean.slice(0, 2);
  }
  return clean
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

/** Estimated minutes remaining at a 300 chars/min reading pace. */
export function estimateMinutesLeft(charCount: number, percent: number): number {
  if (!charCount || charCount <= 0) return 0;
  const remaining = charCount * Math.max(0, 1 - percent);
  return Math.max(1, Math.round(remaining / 300));
}

/** Estimated reading minutes for a single chapter. */
export function estimateChapterMinutes(charCount: number): number {
  if (!charCount || charCount <= 0) return 0;
  return Math.max(1, Math.round(charCount / 300));
}

/** Human-readable file size. */
export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 KB";
  if (bytes >= 1 << 20) return `${(bytes / (1 << 20)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
