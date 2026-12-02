// @vitest-environment jsdom

import { describe, it, expect } from "vitest";
import { renderMarkdown } from "./markdown";

describe("renderMarkdown", () => {
  it("renders GFM markdown and enforces safe external links", () => {
    const html = renderMarkdown("Hello **world** [site](https://example.com)");
    expect(html).toContain("<strong>world</strong>");
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
  });

  it("strips dangerous tags and event handlers", () => {
    const html = renderMarkdown(
      '<p onclick="alert(1)">hi</p><script>evil()</script><iframe src="https://x.test"></iframe><svg onload="x()"></svg>',
    );
    expect(html).toContain("<p>hi</p>");
    expect(html).not.toContain("onclick");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<iframe");
    expect(html).not.toContain("<svg");
  });

  it("removes unsafe link schemes like javascript: and data:", () => {
    const html = renderMarkdown('[bad](javascript:alert(1)) [data](data:text/html,hi)');
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("data:text/html");
    expect(html).not.toContain("href=");
  });

  it("unwraps unknown tags while keeping their text content", () => {
    const html = renderMarkdown("<custom-widget>keep me</custom-widget>");
    expect(html).not.toContain("custom-widget");
    expect(html).toContain("keep me");
  });

  it("drops raw-text, media, and MathML elements completely", () => {
    const html = renderMarkdown(
      '<p>safe</p><textarea><img src=x onerror=alert(1)></textarea><math><mi>x</mi></math><audio src="x"></audio><base href="https://evil.test/">',
    );
    expect(html).toContain("<p>safe</p>");
    expect(html).not.toContain("textarea");
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("<math");
    expect(html).not.toContain("<audio");
    expect(html).not.toContain("<base");
  });

  it("clamps oversized table spans and strips invalid span values", () => {
    const html = renderMarkdown(
      '<table><tr><td colspan="99999" rowspan="0">cell</td><th colspan="-3" rowspan="2">hdr</th></tr></table>',
    );
    expect(html).toContain('colspan="100"');
    expect(html).not.toContain("99999");
    expect(html).not.toContain('rowspan="0"');
    expect(html).not.toContain('colspan="-3"');
    expect(html).toContain('rowspan="2"');
  });

  it("strips control characters from normalized safe hrefs", () => {
    const html = renderMarkdown('<a href="https://example.com/\tpath\n">link</a>');
    expect(html).toContain('href="https://example.com/path"');
  });
});
