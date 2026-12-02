// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { sanitizeSnippet } from "./sanitizeSnippet";

describe("sanitizeSnippet", () => {
  it("preserves safe <mark> tags around matched terms", () => {
    expect(sanitizeSnippet("The <mark>quick</mark> brown fox")).toBe(
      "The <mark>quick</mark> brown fox",
    );
  });

  it("strips attributes from <mark> tags", () => {
    expect(sanitizeSnippet('<mark onclick="alert(1)" style="color:red">hit</mark>')).toBe(
      "<mark>hit</mark>",
    );
  });

  it("removes script, style, iframe, and svg payloads completely", () => {
    expect(sanitizeSnippet('ok <script>alert(1)</script><svg onload="x()">bad</svg> end')).toBe(
      "ok  end",
    );
  });

  it("strips dangerous img/anchor tags while preserving inner text safely", () => {
    expect(sanitizeSnippet('<img src=x onerror=alert(1)><a href="javascript:alert(1)">click</a>')).toBe(
      "click",
    );
  });

  it("escapes plain HTML characters and handles empty inputs", () => {
    expect(sanitizeSnippet("")).toBe("");
    expect(sanitizeSnippet(null)).toBe("");
    expect(sanitizeSnippet("a < b & c > d")).toBe("a &lt; b &amp; c &gt; d");
  });

  it("drops raw-text and MathML elements like textarea, template, and math", () => {
    expect(
      sanitizeSnippet("pre <textarea>secret</textarea><template>hidden</template><math><mi>x</mi></math> post"),
    ).toBe("pre  post");
  });
});
