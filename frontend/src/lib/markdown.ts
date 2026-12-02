// Render markdown produced by the AI features (summaries, Q&A, digests).
//
// The text is LLM output, but the LLM summarizes attacker-influenced feed
// content, so its markdown can carry raw HTML. `marked` does not sanitize,
// and the result is injected via v-html inside a Wails webview — so every
// render is passed through an allowlist sanitizer first.
//
// Framework-agnostic sanitizer.

import { marked } from "marked";

marked.setOptions({ breaks: true, gfm: true });

// Elements removed wholesale, including their text content.
const DROP_TAGS = new Set([
  "script", "style", "iframe", "object", "embed", "noscript",
  "template", "link", "meta", "form", "input", "button", "svg",
  "math", "textarea", "title", "xmp", "select", "option",
  "audio", "video", "base",
]);

// Elements kept as-is. Anything else is unwrapped to its children.
const ALLOWED_TAGS = new Set([
  "p", "br", "hr", "span", "div", "blockquote", "pre", "code",
  "strong", "em", "b", "i", "u", "s", "del", "mark", "sub", "sup",
  "ul", "ol", "li", "a",
  "h1", "h2", "h3", "h4", "h5", "h6",
  "table", "thead", "tbody", "tfoot", "tr", "th", "td",
]);

// Per-tag attribute allowlist. Everything not listed (incl. on* handlers,
// style, srcset) is stripped.
const ALLOWED_ATTRS: Record<string, Set<string>> = {
  a: new Set(["href", "title"]),
  td: new Set(["colspan", "rowspan"]),
  th: new Set(["colspan", "rowspan", "scope"]),
};

const SAFE_HREF = /^(https?:|mailto:)/i;
const MAX_TABLE_SPAN = 100;

function sanitizeElement(el: Element) {
  // Depth-first: process children before the element may be unwrapped.
  for (const child of Array.from(el.children)) sanitizeElement(child);

  const tag = el.tagName.toLowerCase();

  if (DROP_TAGS.has(tag)) {
    el.remove();
    return;
  }
  if (!ALLOWED_TAGS.has(tag)) {
    el.replaceWith(...Array.from(el.childNodes)); // unwrap, keep contents
    return;
  }

  const allowed = ALLOWED_ATTRS[tag];
  for (const attr of Array.from(el.attributes)) {
    if (!allowed || !allowed.has(attr.name.toLowerCase())) {
      el.removeAttribute(attr.name);
    }
  }
  if (tag === "td" || tag === "th") {
    for (const spanAttr of ["colspan", "rowspan"] as const) {
      const rawSpan = el.getAttribute(spanAttr);
      if (rawSpan == null) continue;
      const parsed = Number.parseInt(rawSpan, 10);
      if (!Number.isFinite(parsed) || parsed < 1) {
        el.removeAttribute(spanAttr);
      } else if (parsed > MAX_TABLE_SPAN) {
        el.setAttribute(spanAttr, String(MAX_TABLE_SPAN));
      }
    }
  }
  if (tag === "a") {
    const rawHref = (el.getAttribute("href") ?? "").trim();
    const normalized = rawHref.replace(/[\u0000-\u001F\u007F\s]+/g, "");
    if (SAFE_HREF.test(normalized)) {
      el.setAttribute("href", normalized);
      el.setAttribute("target", "_blank");
      el.setAttribute("rel", "noopener noreferrer nofollow");
    } else {
      el.removeAttribute("href");
    }
  }
}

export function renderMarkdown(text: string): string {
  const raw = marked.parse(text, { async: false });
  // DOMParser documents are inert — nothing here executes.
  const doc = new DOMParser().parseFromString(raw, "text/html");
  for (const child of Array.from(doc.body.children)) sanitizeElement(child);
  return doc.body.innerHTML;
}
