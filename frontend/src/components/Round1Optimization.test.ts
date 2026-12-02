// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { renderMarkdown } from "../lib/markdown";

const read = (rel: string) =>
  readFileSync(new URL(rel, import.meta.url).pathname, "utf8");

describe("Round 1 Optimization Verification Suite", () => {
  it("hardens markdown links against obfuscated javascript: URIs and enforces target=_blank", () => {
    const safe = renderMarkdown("[HiRead](https://example.com)");
    expect(safe).toContain('target="_blank"');
    expect(safe).toContain('rel="noopener noreferrer nofollow"');

    const bad = renderMarkdown('<a href="java\tscript:alert(1)">bad</a>');
    expect(bad).not.toContain("javascript:");
    expect(bad).not.toContain("href=");
  });

  it("wires sanitizeSnippet into TocPane and CommandPalette v-html bindings", () => {
    expect(read("./reader/shared/TocPane.vue")).toContain("sanitizeSnippet(h.snippet)");
    expect(read("./CommandPalette.vue")).toContain("sanitizeSnippet(it.snippet)");
  });

  it("adds high-contrast, forced-colors, sr-only, and focus-ring tokens in base styles", () => {
    const tokensCss = read("../styles/01-tokens.css");
    const baseCss = read("../styles/02-base.css");
    const readerCss = read("../styles/06-reader.css");
    expect(tokensCss).toContain("--focus-ring:");
    expect(tokensCss).toContain("scrollbar-gutter: stable;");
    expect(baseCss).toContain("@media (prefers-contrast: more)");
    expect(baseCss).toContain("@media (forced-colors: active)");
    expect(baseCss).toContain(".sr-only");
    expect(readerCss).toContain("scroll-margin-top: 72px");
  });

  it("localizes ImageViewer rotate controls and adds aria-live + aria-keyshortcuts", () => {
    const ivSrc = read("./ImageViewer.vue");
    expect(ivSrc).not.toContain('title="Rotate 90° (R)"');
    expect(ivSrc).toContain("reader.viewerRotateHint");
    expect(ivSrc).toContain('aria-live="polite"');
    expect(ivSrc).toContain("rotateLeft");
  });

  it("adds aria-modal to reader overlay and removes duplicate Escape listener in CommandPalette", () => {
    const appSrc = read("../App.vue");
    const cpSrc = read("./CommandPalette.vue");
    expect(appSrc).toContain('aria-modal="true"');
    expect(cpSrc).not.toContain("onWindowEsc");
    expect(cpSrc).toContain('aria-live="polite"');
    expect(cpSrc).toContain("commandPalette.resultsLabel");
  });

  it("adds keyboard shortcuts to QuoteCardModal and cleans timers in DangerZone & PdfView", () => {
    const qcSrc = read("./QuoteCardModal.vue");
    const dzSrc = read("./settings/DangerZone.vue");
    const pvSrc = read("./reader/pdf/PdfView.vue");
    expect(qcSrc).toContain("onCardKeydown");
    expect(qcSrc).toContain("copyText(");
    expect(dzSrc).toContain("clearTimeout(reloadTimer)");
    expect(pvSrc).toContain("flashTimers.clear()");
  });
});
