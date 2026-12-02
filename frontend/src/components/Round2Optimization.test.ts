// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const read = (rel: string) =>
  readFileSync(new URL(rel, import.meta.url).pathname, "utf8");

describe("Round 2 Optimization Verification Suite", () => {
  it("eliminates all bare navigator.clipboard.writeText calls across components", () => {
    const files = [
      "./AIAssistant.vue",
      "./BookDetailsDialog.vue",
      "./BookPreviewModal.vue",
      "./HighlightCard.vue",
      "./HighlightPopover.vue",
      "./HighlightReviewList.vue",
      "./HighlightsPane.vue",
      "./Library.vue",
      "./MonthlyCardModal.vue",
      "./StatsPane.vue",
      "./reader/pdf/PdfReader.vue",
      "./reader/pdf/PdfTextView.vue",
      "./reader/shared/ChapterSummary.vue",
      "./reader/text/TextReader.vue",
      "./settings/ShortcutsSection.vue",
    ];
    for (const f of files) {
      const src = read(f);
      expect(src, `${f} still has bare clipboard.writeText`).not.toContain("navigator.clipboard.writeText");
      expect(src, `${f} should import copyText`).toContain("copyText");
    }
  });

  it("adds aria-current, aria-keyshortcuts, and live library count badge to StudioHeader", () => {
    const sh = read("./StudioHeader.vue");
    expect(sh).toContain(':aria-current="ui.middlePane === \'library\' ? \'page\' : undefined"');
    expect(sh).toContain("aria-keyshortcuts");
    expect(sh).toContain("studio-nav-pill-count");
  });

  it("adds keyboard shortcuts and aria-live month announcement to MonthlyCardModal", () => {
    const mc = read("./MonthlyCardModal.vue");
    expect(mc).toContain('e.key.toLowerCase() === "s"');
    expect(mc).toContain('aria-live="polite"');
    expect(mc).toContain('aria-keyshortcuts="Control+S Meta+S"');
  });

  it("removes legacy dead CSS rules from studio, overlays, and highlights stylesheets", () => {
    const overlays = read("../styles/05-overlays.css");
    const hl = read("../styles/07-highlights.css");
    const shell = read("../styles/03-studio-shell.css");
    expect(overlays).not.toContain(".discover-row");
    expect(overlays).not.toContain(".modal-explore");
    expect(hl).not.toContain(".hl-export-menu");
    expect(shell).not.toContain(".rail-badge");
  });
});
