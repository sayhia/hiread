// Allowlist sanitizer for search result snippets rendered via v-html.
// Backend FTS5 and PDF text search wrap matching query terms in <mark>…</mark>,
// while the surrounding book text may contain untrusted HTML fragments.
// Strips all tags and attributes except bare <mark>…</mark>.

const DROP_TAGS = new Set([
  "script", "style", "iframe", "object", "embed", "svg",
  "noscript", "template", "math", "textarea", "title", "xmp",
]);

export function sanitizeSnippet(raw: string | undefined | null): string {
  if (!raw) return "";
  const doc = new DOMParser().parseFromString(raw, "text/html");
  const out: string[] = [];

  function walk(node: Node) {
    if (node.nodeType === Node.TEXT_NODE) {
      out.push(escapeHtml(node.textContent ?? ""));
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    if (DROP_TAGS.has(tag)) {
      return;
    }
    if (tag === "mark") {
      out.push("<mark>");
      for (const child of Array.from(el.childNodes)) walk(child);
      out.push("</mark>");
      return;
    }
    for (const child of Array.from(el.childNodes)) walk(child);
  }

  for (const child of Array.from(doc.body.childNodes)) walk(child);
  return out.join("");
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
