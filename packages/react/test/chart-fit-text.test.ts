import { describe, expect, test } from "bun:test";
import { fitText, shownWidth, textWidth } from "../src/blocks/chart/adapters/heatmap-logic.ts";

/** The rule, one character at a time: what `fitText` has to give. */
function oneByOne(text: string, max: number, fontSize: number, widthOf = textWidth): string {
  if (widthOf(text, fontSize) <= max) return text;
  let cut = [...text];
  while (cut.length > 1 && widthOf(`${cut.join("")}…`, fontSize) > max) cut = cut.slice(0, -1);
  return `${cut.join("")}…`;
}

describe("fitText", () => {
  test("cuts where removing one character at a time would", () => {
    const texts = ["", "a", "ab", "Tokyo (main) office", "東京本社 営業部", "👩‍💻👩‍💻 dev", "iiiiWWWW"];
    for (const widthOf of [textWidth, shownWidth])
      for (const text of [...texts, texts.join(" / ")])
        for (let max = -1; max <= 400; max += 0.7)
          expect(fitText(text, max, 12, widthOf)).toBe(oneByOne(text, max, 12, widthOf));
  }, 60_000);

  test("a very long text is cut in time that grows with its length", () => {
    const text = "a".repeat(30_000);
    const start = performance.now();
    const cut = fitText(text, 100, 12, shownWidth);
    expect(performance.now() - start).toBeLessThan(1_000);
    expect(cut.endsWith("…")).toBe(true);
  }, 60_000);
});
