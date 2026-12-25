// m9.md 3.5 / S24: the toggle label helper does bounded work, and its four slow patterns are linear.
import { describe, expect, test } from "bun:test";
import { markdownPlainText } from "../src/blocks/insight/markdown-text.ts";

const fill = (unit: string, length: number) =>
  unit.repeat(Math.ceil(length / unit.length)).slice(0, length);

/** The fastest of three runs, so a busy machine does not fail a linear function. */
function time(source: string): number {
  let best = Infinity;
  for (let i = 0; i < 3 && best >= 50; i += 1) {
    const start = performance.now();
    markdownPlainText(source);
    best = Math.min(best, performance.now() - start);
  }
  return best;
}

// The label reads the first 20,000 code points only, so these are the size of that window too: a
// slow pattern shows at it (quadratic work on 20,000 characters is already far over the bound).
describe("markdownPlainText on hostile input", () => {
  test.each([
    // one per slow pattern: heading, image, link, tag
    ["# a" + " ".repeat(100_000) + "b"],
    ["# " + "a ".repeat(50_000) + "#b"],
    [fill("![", 100_000)],
    [fill("[", 100_000)],
    [fill("[a](", 100_000)],
    [fill("<a", 100_000)],
    [fill("</a ", 100_000)],
    // flattenLine: one marker per round
    ["> ".repeat(50_000)],
    ["- ".repeat(50_000)],
    ["1. ".repeat(33_000)],
    // m9.md 3.5 inputs
    [fill("*a_ ", 100_000)],
    [fill("**a", 100_000)],
    [fill("~~a", 100_000)],
    [fill("](", 100_000)],
    [fill("[a][", 100_000)],
    [fill("`a", 100_000)],
    ["`".repeat(100_000)],
    // the code fence: a long run, other text, then one more backtick
    ["`".repeat(10_000) + "a`" + "b".repeat(9_900)],
  ])("%#: under 50 ms", (source) => {
    expect(time(source)).toBeLessThan(50);
  });

  test("a heading, link, image and tag keep their results", () => {
    expect(markdownPlainText("#  # x")).toBe("# x");
    expect(markdownPlainText("# #")).toBe("#");
    expect(markdownPlainText("#  #")).toBe("#");
    expect(markdownPlainText("# a ##  ")).toBe("a");
    expect(markdownPlainText("# a#")).toBe("a#");
    expect(markdownPlainText("# # #")).toBe("#");
    expect(markdownPlainText("### ")).toBe("");
    expect(markdownPlainText("####### a")).toBe("####### a");
    expect(markdownPlainText("#a")).toBe("#a");
    expect(markdownPlainText("[a [b](u) ![c](v) <b x> [d] (e) [f](")).toBe("a [b c [d] (e) [f](");
    expect(markdownPlainText("<a\n<b>x</b> <5% and >3%")).toBe("<a x <5% and >3%");
  });

  test("a source over 20,000 code points is cut, not parsed", () => {
    const label = markdownPlainText(`**head**\n${"😀".repeat(30_000)}`);
    expect(label.startsWith("head 😀")).toBe(true);
    expect([...label].length).toBeLessThanOrEqual(20_000);
    // No surrogate pair was split.
    expect(label).not.toMatch(/\p{Surrogate}/u);
  });
});
