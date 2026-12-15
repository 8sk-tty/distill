// KPI grid extensions (m3.md §3.9): up to three comparisons, target + achievement bar, sparkline,
// the truncation diagnostic. Server render only; the diagnostic itself is reported from an effect, so
// its decision is tested as a pure function (hasTruncatedComparisons) and the report in Playwright.
import type { KpiItem } from "@8sk-tty/distill-schema";
import { describe, expect, test } from "bun:test";
import { KpiGrid } from "../src/blocks/kpi-grid/index.tsx";
import {
  achievementFill,
  ACHIEVEMENT_FORMAT,
  hasTruncatedComparisons,
  pickComparisons,
  sparklinePath,
} from "../src/blocks/kpi-grid/logic.ts";
import { makeProps, render } from "./blocks-simple-helpers.tsx";
import { withRenderContext } from "./render-context-helper.tsx";

const grid = (items: KpiItem[], options?: Parameters<typeof makeProps>[1]) =>
  render(withRenderContext(<KpiGrid {...makeProps({ items }, options)} />)).replaceAll(
    "&quot;",
    '"',
  );
const cmp = (n: number) => ({ label: `c${n}`, value: n / 100, kind: "relative" as const });

describe("comparisons: up to three", () => {
  test("pickComparisons returns the first three, in order", () => {
    const item: KpiItem = { label: "L", value: 1, comparisons: [1, 2, 3, 4, 5].map(cmp) };
    expect(pickComparisons(item).map((p) => p.comparison.label)).toEqual(["c1", "c2", "c3"]);
  });

  test("fewer than three are all returned; none gives an empty list", () => {
    expect(pickComparisons({ label: "L", value: 1, comparisons: [cmp(1), cmp(2)] })).toHaveLength(
      2,
    );
    expect(pickComparisons({ label: "L", value: 1 })).toEqual([]);
    expect(pickComparisons({ label: "L", value: 1, comparisons: [] })).toEqual([]);
  });

  test("each keeps its own sentiment, falling back to the item's", () => {
    const picked = pickComparisons({
      label: "L",
      value: 1,
      sentiment: "negative",
      comparisons: [{ ...cmp(1), sentiment: "positive" }, cmp(2)],
    });
    expect(picked.map((p) => p.sentiment)).toEqual(["positive", "negative"]);
  });

  test("truncation: exactly three is not truncated, four is", () => {
    expect(hasTruncatedComparisons({ label: "L", value: 1, comparisons: [1, 2, 3].map(cmp) })).toBe(
      false,
    );
    expect(
      hasTruncatedComparisons({ label: "L", value: 1, comparisons: [1, 2, 3, 4].map(cmp) }),
    ).toBe(true);
    expect(hasTruncatedComparisons({ label: "L", value: 1 })).toBe(false);
  });

  test("the card shows three comparison lines and not the fourth", () => {
    const out = grid([{ label: "Sales", value: 1, comparisons: [1, 2, 3, 4].map(cmp) }]);
    expect(out).toContain("c1");
    expect(out).toContain("c2");
    expect(out).toContain("c3");
    expect(out).not.toContain("c4");
    expect(out.match(/data-sentiment=/g)?.length).toBe(3);
  });

  test("comparisons wrap instead of overflowing on a narrow card", () => {
    const out = grid([{ label: "Sales", value: 1, comparisons: [1, 2].map(cmp) }], {
      tier: "narrow",
    });
    expect(out).toContain("ds:flex-wrap");
  });

  test("the numbers are isolated from the surrounding direction (<bdi>)", () => {
    const out = grid([{ label: "Sales", value: 1, comparisons: [cmp(1)] }]);
    expect(out.match(/<bdi>/g)?.length).toBeGreaterThanOrEqual(2);
  });
});

describe("target and achievement", () => {
  const withTarget = (target: NonNullable<KpiItem["target"]>): KpiItem => ({
    label: "Sales",
    value: 181,
    format: { style: "decimal" },
    target,
  });

  test("a target shows `Target value` through format.number, with the target's own format", () => {
    const out = grid([withTarget({ value: 200, format: { style: "currency", currency: "JPY" } })]);
    expect(out).toContain("Target");
    expect(out).toContain('200|{"style":"currency","currency":"JPY"}');
  });

  test("without its own format the target uses the item's", () => {
    expect(grid([withTarget({ value: 200 })])).toContain('200|{"style":"decimal"}');
  });

  test("the target's label replaces the word `Target`", () => {
    const out = grid([withTarget({ value: 200, label: "Goal" })]);
    expect(out).toContain("Goal");
    expect(out).not.toContain(">Target<");
  });

  test("achievement shows the rate (one decimal, no plus sign) and a bar", () => {
    const out = grid([withTarget({ value: 200, achievement: 0.905 })]);
    expect(out).toContain("Achievement");
    expect(out).toContain(`0.905|${JSON.stringify(ACHIEVEMENT_FORMAT)}`);
    expect(out).toContain("data-distill-achievement-bar");
    expect(out).toContain("inline-size:90.5%");
  });

  test("no achievement: no rate and no bar (the library never divides value by target)", () => {
    const out = grid([withTarget({ value: 200 })]);
    expect(out).toContain("Target");
    expect(out).not.toContain("Achievement");
    expect(out).not.toContain("data-distill-achievement-bar");
  });

  test("an achievement of 0 still draws an empty bar and a rate", () => {
    const out = grid([withTarget({ value: 200, achievement: 0 })]);
    expect(out).toContain("data-distill-achievement-bar");
    expect(out).toContain("inline-size:0%");
  });

  test("the bar is clamped to 0..100% while the text keeps the real number", () => {
    expect(achievementFill(0.92)).toBe(0.92);
    expect(achievementFill(1.3)).toBe(1);
    expect(achievementFill(-0.2)).toBe(0);
    const over = grid([withTarget({ value: 200, achievement: 1.3 })]);
    expect(over).toContain("inline-size:100%");
    expect(over).toContain("1.3|");
    const under = grid([withTarget({ value: 200, achievement: -0.2 })]);
    expect(under).toContain("inline-size:0%");
    expect(under).toContain("-0.2|");
  });

  test("the rate is formatted without a plus sign and keeps a minus", () => {
    expect(ACHIEVEMENT_FORMAT).toMatchObject({ style: "percent", signDisplay: "auto" });
  });

  test("the bar uses the series colour variable and is hidden from assistive technology", () => {
    const out = grid([withTarget({ value: 200, achievement: 0.5 })]);
    expect(out).toContain("--ds-series-1");
    expect(out).toMatch(
      /data-distill-achievement-bar[^>]*aria-hidden="true"|aria-hidden="true"[^>]*data-distill-achievement-bar/,
    );
  });

  test("no target: no target line at all", () => {
    expect(grid([{ label: "Sales", value: 1 }])).not.toContain("Target");
  });
});

describe("sparkline", () => {
  const spark = (values: (number | null)[]): KpiItem => ({
    label: "Sales",
    value: 1,
    sparkline: { values },
  });

  test("an SVG polyline in the series colour, hidden from assistive technology, with no text or axes", () => {
    const out = grid([spark([1, 3, 2, 5])]);
    expect(out).toMatch(/<svg[^>]*aria-hidden="true"/);
    expect(out).toContain("--ds-series-1");
    expect(out).toContain("<path");
    expect(out).not.toContain("<text");
    expect(out).toContain("data-distill-sparkline");
  });

  test("no sparkline, no svg", () => {
    expect(grid([{ label: "Sales", value: 1 }])).not.toContain("<svg");
  });

  test("a series with a null is cut into separate runs: two M commands", () => {
    const d = sparklinePath([1, 2, null, 3, 4]);
    expect(d.match(/M/g)?.length).toBe(2);
  });

  test("a series without a null is one run", () => {
    expect(sparklinePath([1, 2, 3]).match(/M/g)?.length).toBe(1);
  });

  test("a flat series sits in the middle (no division by zero, no NaN)", () => {
    const d = sparklinePath([5, 5, 5]);
    expect(d).not.toContain("NaN");
    expect(d).not.toContain("Infinity");
    const ys = [...d.matchAll(/\d+(?:\.\d+)? (\d+(?:\.\d+)?)/g)].map((m) => m[1]);
    expect(new Set(ys).size).toBe(1);
    expect(Number(ys[0])).toBe(12);
  });

  test("a single value between nulls is a dot (the point repeated)", () => {
    const d = sparklinePath([null, 4, null, 1, 2]);
    expect(d.match(/M/g)?.length).toBe(2);
    const first = d.split(" M")[0] ?? "";
    const [m, l] = first.split(" L");
    expect(m?.replace("M", "")).toBe(l);
  });

  test("all null gives no path and no svg", () => {
    expect(sparklinePath([null, null])).toBe("");
    expect(grid([spark([null, null])])).not.toContain("<path");
  });

  test("higher values are drawn higher (smaller y)", () => {
    const d = sparklinePath([0, 10]);
    const ys = [...d.matchAll(/(\d+(?:\.\d+)?) (\d+(?:\.\d+)?)/g)].map((m) => Number(m[2]));
    expect(ys[1]).toBeLessThan(ys[0]!);
  });
});
