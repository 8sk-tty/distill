// m9.md 3.5: a line that opens with more than 100 container markers is not parsed, since the parser is
// quadratic in the markers of one line. The text takes the plain fallback.
import { describe, expect, test } from "bun:test";
import { renderToString } from "react-dom/server";
import { MarkdownContent } from "../src/blocks/markdown/index.tsx";
import { tooHeavyToParse } from "../src/blocks/markdown/limits.ts";
import { BODY_FONT_PX, BODY_LINE_PX } from "../src/slides/plan/constants.ts";
import { markdownHeight } from "../src/slides/plan/markdown.ts";
import { textHeight } from "../src/slides/plan/text.ts";

const run = (markers: string[], n: number) =>
  Array.from({ length: n }, (_, i) => markers[i % markers.length]).join("");

const KINDS: [name: string, markers: string[]][] = [
  ["`>` with no space", [">"]],
  ["`> `", ["> "]],
  ["`- `", ["- "]],
  ["`+ `", ["+ "]],
  ["`* `", ["* "]],
  ["`-` and a tab", ["-\t"]],
  ["`1. `", ["1. "]],
  ["`123456789) `", ["123456789) "]],
  ["a mix", ["> ", "- ", "1) ", "+\t ", ">", "* "]],
];

const PLACES: ((line: string) => string)[] = [
  (line) => line,
  (line) => `text\n\n${line}`,
  (line) => `text\r\n${line}\r\nmore`,
  (line) => `text\r${line}`,
  (line) => `  \t${line}`,
  // The parser drops a byte order mark.
  (line) => `\uFEFF${line}`,
];

describe("the marker limit", () => {
  test.each(KINDS)("%s: 100 are parsed, 101 are not, wherever the line is", (_name, markers) => {
    for (const place of PLACES) {
      expect(tooHeavyToParse(place(`${run(markers, 100)}x`))).toBe(false);
      expect(tooHeavyToParse(place(`${run(markers, 101)}x`))).toBe(true);
    }
  });

  test.each(["[^a]:", "[^a\\]]: ", "> [^note-1]: "])(
    "a footnote definition is a container marker too: %s",
    (label) => {
      const rest = 100 - (label.startsWith(">") ? 2 : 1);
      expect(tooHeavyToParse(`${label}${"- ".repeat(rest)}x`)).toBe(false);
      expect(tooHeavyToParse(`text\n\n${label}${"- ".repeat(rest + 1)}x`)).toBe(true);
    },
  );

  test.each([
    ["a thematic break of -", "- ".repeat(5_000)],
    ["a thematic break of *", `text\n\n  ${"* \t".repeat(3_000)}\r\ntext`],
    ["101 markers on two lines", `${"> ".repeat(60)}a\n${"> ".repeat(60)}b`],
    ["a number of ten digits", `${"- ".repeat(100)}1234567890. x`],
    ["markers with no space after them", "-".repeat(500)],
  ])("%s is parsed", (_name, source) => {
    expect(tooHeavyToParse(source)).toBe(false);
  });

  test("an ordinary nested list and a thematic break stay formatted", () => {
    const html = renderToString(
      <MarkdownContent content={`- a\n  - b\n    1. c\n\n${"- ".repeat(200)}`} />,
    );
    expect(html).toContain("<ol");
    expect(html).toContain("<hr");
  });

  test.each([
    `${"- ".repeat(9_999)}aa`,
    `${"1. ".repeat(6_600)}aa`,
    `[^a]: ${"- ".repeat(9_990)}aa`,
  ])(
    "%#: a long marker run is drawn plain at once",
    (source) => {
      const start = performance.now();
      const html = renderToString(<MarkdownContent content={source} />);
      expect(performance.now() - start).toBeLessThan(200);
      expect(html).toContain("ds:whitespace-pre-wrap");
    },
    60_000,
  );

  test("the planned slide height is that of the plain text", () => {
    const source = `${"- ".repeat(101)}x\n\na\nb`;
    expect(markdownHeight(source, 600)).toBe(
      textHeight(source.split("\n"), 600, BODY_FONT_PX, BODY_LINE_PX),
    );
  });
});
