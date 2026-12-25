// The planned height of markdown (m9.md 3.5): a text over the length limit is drawn as plain text, and
// the estimate of an ordinary paragraph is linear in its lines.
import { describe, expect, test } from "bun:test";
import { BODY_FONT_PX, BODY_LINE_PX } from "../src/slides/plan/constants.ts";
import { markdownHeight } from "../src/slides/plan/markdown.ts";
import { textHeight } from "../src/slides/plan/text.ts";

const WIDTH = 600;
const CALLOUT = { fontPx: 14, linePx: 20, headingsAsParagraph: true };

/** The fastest of three runs, so a busy machine does not fail a linear function. */
function time(source: string): number {
  let best = Infinity;
  for (let i = 0; i < 3 && best >= 50; i += 1) {
    const start = performance.now();
    markdownHeight(source, WIDTH);
    best = Math.min(best, performance.now() - start);
  }
  return best;
}

describe("markdownHeight over the length limit", () => {
  // Soft breaks, blank lines, a table and a fence: none of them is formatted in the plain text.
  const source = "# head\n\na\nb\n\n|x|y|\n|-|-|\n```\nc\n```\n".repeat(700);

  test.each([
    [undefined, BODY_FONT_PX, BODY_LINE_PX],
    [CALLOUT, CALLOUT.fontPx, CALLOUT.linePx],
  ])("is the height of the plain text, every line kept", (style, fontPx, linePx) => {
    expect([...source].length).toBeGreaterThan(20_000);
    expect(markdownHeight(source, WIDTH, style)).toBe(
      textHeight(source.split("\n"), WIDTH, fontPx, linePx),
    );
  });

  test("starts at 20,001 code points, not at 20,000", () => {
    const at = "a\n".repeat(10_000);
    // One paragraph of 20,000 characters (soft breaks joined), against one line for each source line.
    expect(markdownHeight(at, WIDTH)).toBeLessThan(markdownHeight(`${at}a`, WIDTH) / 10);
    expect(markdownHeight("😀\n".repeat(10_000), WIDTH)).toBe(markdownHeight(at, WIDTH));
  });
});

describe("markdownHeight on many lines", () => {
  test.each([
    ["a\n".repeat(10_000)],
    ["a\\\n".repeat(6_666)],
    ["a  \n".repeat(5_000)],
    [`- ${"a\n".repeat(9_999)}`],
  ])("%#: under 50 ms", (source) => {
    expect(time(source)).toBeLessThan(50);
  });

  test("a continued paragraph is measured whole, at its end and before what follows", () => {
    const line = "a".repeat(30);
    const joined = textHeight([`${line} ${line} ${line}`], WIDTH, BODY_FONT_PX, BODY_LINE_PX);
    const one = textHeight([line], WIDTH, BODY_FONT_PX, BODY_LINE_PX);
    expect(joined).toBeGreaterThan(one);
    expect(markdownHeight(`${line}\n${line}\n${line}`, WIDTH)).toBe(joined);
    for (const next of ["\n\nx", "\n- x", "\n```\nx\n```", "\n# x", "\n|x|\n|-|"])
      expect(markdownHeight(`${line}\n${line}\n${line}${next}`, WIDTH)).toBe(
        joined - one + markdownHeight(`${line}${next}`, WIDTH),
      );
  });
});
