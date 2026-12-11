// The runtime <style> for page numbers and margin text (ADR 0003 amendment). It is a security
// boundary: document text must never close the <style> element or add CSS.
import { describe, expect, test } from "bun:test";
import { PAGE } from "../src/internal/geometry.ts";
import { cssString, pageNames, pageStyle } from "../src/print/cover/page-style.ts";

/** Reads a CSS string literal the way a CSS parser does, for the two forms `cssString` writes. */
const decode = (literal: string): string =>
  literal
    .slice(1, -1)
    .replace(/\\([0-9A-F]+) /g, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)));

const HOSTILE: [string, string][] = [
  ["double quote", 'a"b'],
  ["single quote", "a'b"],
  ["backslash", "a\\b"],
  ["trailing backslash", "ab\\"],
  ["line feed", "a\nb"],
  ["carriage return", "a\rb"],
  ["form feed", "a\fb"],
  ["closing brace", "} body { display: none } {"],
  ["semicolon", "x; color: red"],
  ["style end tag", "</style><script>alert(1)</script>"],
  ["upper-case style end tag", "</STYLE >"],
  ["comment opener", "/* x"],
  ["C0 and C1 controls", "\u0001\u001F\u007F\u0080\u009F"],
  ["line and paragraph separators", "a b c"],
  ["bidi controls", "؜‎‏‪‫‬‭‮⁦⁧⁨⁩"],
  ["astral character", "𠮷😀"],
  ["escape followed by a space", "é b"],
  ["Japanese with punctuation", '社外秘 "x" \\ } ; </style><b>INJECTED</b>'],
  ["something that looks like an escape", "\\41 \\0022 "],
];

describe("cssString", () => {
  test.each(HOSTILE)("%s: only letters, digits, spaces and escapes remain", (_, text) => {
    const literal = cssString(text);
    expect(literal).toStartWith('"');
    expect(literal).toEndWith('"');
    expect(literal.slice(1, -1)).toMatch(/^(?:[A-Za-z0-9 ]|\\[0-9A-F]+ )*$/);
    expect(decode(literal)).toBe(text);
  });

  test("an escape keeps its terminator and a following space stays", () => {
    expect(cssString("é b")).toBe('"\\E9  b"');
  });

  test("NUL and lone surrogates become U+FFFD", () => {
    expect(cssString("a\u0000b\uD800c\uDFFF")).toBe('"a\\FFFD b\\FFFD c\\FFFD "');
  });
});

describe("pageNames", () => {
  test.each([":r0:", "«r0»", "_r_0_", "a-b", ':r0:"} x {', "«R1H2»"])(
    "%s gives CSS identifiers",
    (id) => {
      const names = pageNames(id);
      expect(names.body).toMatch(/^distill-[A-Za-z0-9_]+$/);
      expect(names.cover).toBe(`${names.body}-cover`);
    },
  );

  test("every other character, `_` included, becomes _hex_", () => {
    expect(pageNames(":r0:").body).toBe("distill-_3a_r0_3a_");
    expect(pageNames("a_b").body).toBe("distill-a_5f_b");
  });

  test("different ids never share a name", () => {
    const ids = [":r0:", "«r0»", "_3a_r0_3a_", "r0", ":r:0", ":r0"];
    const names = ids.flatMap((id) => Object.values(pageNames(id)));
    expect(new Set(names).size).toBe(names.length);
  });
});

describe("pageStyle", () => {
  const id = ":r0:";
  const { body, cover } = pageNames(id);
  const css = pageStyle({ reactId: id, confidentiality: "Internal" });
  const count = (text: string, char: string) => text.split(char).length - 1;
  /** The text of the `@page <name> { … }` block, nested margin boxes included. */
  const pageBlock = (source: string, name: string): string => {
    const start = source.indexOf(`@page ${name} {`);
    expect(start, `@page ${name} exists`).toBeGreaterThanOrEqual(0);
    let depth = 0;
    for (let i = source.indexOf("{", start); i < source.length; i++) {
      if (source[i] === "{") depth++;
      if (source[i] === "}" && --depth === 0) return source.slice(start, i + 1);
    }
    throw new Error("unbalanced");
  };

  test.each([body, cover])("@page %s restates the A4 size and margin", (name) => {
    const block = pageBlock(css, name);
    expect(block).toContain(`size: ${PAGE.widthMm}mm ${PAGE.heightMm}mm;`);
    expect(block).toContain(`margin: ${PAGE.marginMm}mm;`);
  });

  test("n / N bottom right, the confidentiality bottom left, nothing in the header", () => {
    const block = pageBlock(css, body);
    expect(block).toMatch(/@bottom-right \{ content: counter\(page\) " \/ " counter\(pages\);/);
    expect(block).toContain(`@bottom-left { content: ${cssString("Internal")};`);
    expect(css).not.toContain("@top");
  });

  test("without a confidentiality there is no bottom-left box", () => {
    expect(pageStyle({ reactId: id })).not.toContain("@bottom-left");
  });

  test("the cover page empties every box the other pages use", () => {
    const block = pageBlock(css, cover);
    expect(block).toContain("@bottom-right { content: none; }");
    expect(block).toContain("@bottom-left { content: none; }");
  });

  test("only @page rules and selectors gated on the printing marker, outside any layer", () => {
    expect(css).not.toContain("@layer");
    expect(css.match(/@[a-z-]+/g)?.sort()).toEqual([
      "@bottom-left",
      "@bottom-left",
      "@bottom-right",
      "@bottom-right",
      "@media",
      "@page",
      "@page",
    ]);
    const media = css.slice(css.indexOf("@media print {") + "@media print {".length);
    const selectors = [...media.matchAll(/([^{}]+)\{/g)].map((m) => m[1]!.trim());
    expect(selectors).toEqual([
      `html[data-distill-printing] .ds-root:has(> style[data-distill-page-scope="${body}"])`,
      `html[data-distill-printing] [data-distill-cover="${body}"]`,
    ]);
  });

  test.each(HOSTILE)("%s in the confidentiality adds no CSS and no markup", (_, text) => {
    const hostile = pageStyle({ reactId: id, confidentiality: text });
    const plain = pageStyle({ reactId: id, confidentiality: "x" });
    for (const char of ["{", "}", '"', ";", "\n"]) {
      expect(count(hostile, char), `number of ${JSON.stringify(char)}`).toBe(count(plain, char));
    }
    expect(hostile).not.toContain("<");
    expect(hostile).toBe(plain.replace(cssString("x"), () => cssString(text)));
  });

  test("a hostile id cannot add CSS either", () => {
    const hostile = pageStyle({ reactId: '</style>"]{}', confidentiality: "x" });
    expect(hostile).not.toContain("<");
    expect(count(hostile, "{")).toBe(count(pageStyle({ reactId: id, confidentiality: "x" }), "{"));
  });
});
