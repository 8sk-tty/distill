// What the scatter, funnel and waterfall plots draw and write (m4.md 3.9), from the rows and the fields the Renderer
// resolved: positions, and every text on the chart. Only cell values and waterfall increments are ever written.
import { describe, expect, test } from "bun:test";
import { funnelStages, scatterSeries, waterfallBars } from "../src/blocks/chart/adapters/models.ts";
import type { ResolvedField } from "../src/blocks/chart/adapter.ts";

const field = (key: string, label: string = key): ResolvedField => ({
  key,
  label,
  type: undefined,
  format: (v) => (v === null || v === undefined ? "-" : `<${String(v)}>`),
});
const formatNumber = (v: number | null, spec?: { signDisplay?: string }) =>
  `${spec?.signDisplay === "exceptZero" && (v ?? 0) > 0 ? "+" : ""}${v}`;

describe("waterfallBars", () => {
  const rows = [
    { item: "start", change: 1000, total: true, running: 1000 },
    { item: "up", change: 300, total: false, running: 1300 },
    { item: "down", change: -200, total: false, running: 1100 },
    { item: "crash", change: -1500, total: false, running: null },
    { item: "gap", change: null, total: false, running: null },
    { item: "end", change: -400, total: true, running: null },
  ];
  const bars = waterfallBars({
    rows,
    x: field("item"),
    series: field("change", "Change"),
    totalFlag: field("total"),
    cumulative: field("running", "Running"),
    formatNumber,
  });

  test("a base under each bar (the lower end) and the bar's length, also across 0", () => {
    expect(bars.map((b) => [b.base, b.delta])).toEqual([
      [0, 1000],
      [1000, 300],
      [1100, 200],
      [-400, 1500],
      [0, 0],
      [-400, 400],
    ]);
  });
  test("kinds: total, increase, decrease; a row without a number has none", () => {
    expect(bars.map((b) => b.kind)).toEqual([
      "total",
      "increase",
      "decrease",
      "decrease",
      undefined,
      "total",
    ]);
  });
  test("an increment writes its delta with a sign, a total its own value", () => {
    expect(bars.map((b) => b.valueText)).toEqual([
      "<1000>",
      "+300",
      "-200",
      "-1500",
      undefined,
      "<-400>",
    ]);
  });
  test("the cumulative text is the cell's, only where there is one", () => {
    expect(bars.map((b) => b.cumulativeText)).toEqual([
      "<1000>",
      "<1300>",
      "<1100>",
      undefined,
      undefined,
      undefined,
    ]);
  });
  test("the tooltip has the item, the value and the cumulative, nothing computed", () => {
    expect(bars[1]?.tip).toEqual(["<up>", "Change: +300", "Running: <1300>"]);
  });
  test("without totalFlag or cumulative columns", () => {
    const plain = waterfallBars({
      rows,
      x: field("item"),
      series: field("change"),
      formatNumber,
    });
    expect(plain[0]?.kind).toBe("increase");
    expect(plain.some((b) => b.cumulativeText !== undefined)).toBe(false);
  });
});

describe("funnelStages", () => {
  const stages = funnelStages({
    rows: [
      { step: "a", count: 10000, rate: null },
      { step: "b", count: 4200, rate: 0.42 },
      { step: "c", count: null, rate: 0.1 },
      { step: "d", count: 640, rate: 0.3 },
    ],
    x: field("step"),
    series: field("count", "Count"),
    conversion: field("rate", "Rate"),
  });
  test("row order; a row without a value above 0 is not a stage", () => {
    expect(stages.map((s) => [s.name, s.value])).toEqual([
      ["<a>", 10000],
      ["<b>", 4200],
      ["<d>", 640],
    ]);
  });
  test("conversion goes with the stage it leads into; none when the cell is empty", () => {
    expect(stages.map((s) => s.conversionText)).toEqual([undefined, "<0.42>", "<0.3>"]);
  });
  test("the tooltip has the stage, the value and the conversion", () => {
    expect(stages[1]?.tip).toEqual(["<b>", "Count: <4200>", "Rate: <0.42>"]);
  });
});

describe("scatterSeries", () => {
  const rows = [
    { px: 1, a: 10, b: null, size: 1, name: "one" },
    { px: 2, a: 20, b: 5, size: 100, name: "two" },
    { px: null, a: 30, b: 6, size: 400, name: "none" },
    { px: 3, a: null, b: 7, size: null, name: "three" },
  ];
  const series = [
    { field: field("a", "A"), hidden: false },
    { field: field("b", "B"), hidden: false },
  ];
  const all = scatterSeries({
    rows,
    x: field("px", "Price"),
    series,
    size: field("size", "Size"),
    pointLabel: field("name"),
  });

  test("a series has a point for each row with both x and its value", () => {
    expect(all.map((s) => s.points.map((p) => [p.x, p.y]))).toEqual([
      [
        [1, 10],
        [2, 20],
      ],
      [
        [2, 5],
        [3, 7],
      ],
    ]);
  });
  test("bubble area from the radius 4..16 by sqrt over all loaded rows; no size is the smallest", () => {
    const radius = (area: number | undefined) => Math.sqrt((area ?? 0) / Math.PI);
    // sizes 1..400: sqrt 1..20
    expect(radius(all[0]?.points[0]?.area)).toBeCloseTo(4);
    expect(radius(all[0]?.points[1]?.area)).toBeCloseTo(4 + 12 * (9 / 19));
    expect(radius(all[1]?.points[1]?.area)).toBeCloseTo(4);
  });
  test("hidden series are left out, and do not change the radii", () => {
    const one = scatterSeries({
      rows,
      x: field("px", "Price"),
      series: [{ ...series[0]!, hidden: true }, series[1]!],
      size: field("size", "Size"),
    });
    expect(one.map((s) => s.index)).toEqual([1]);
    expect(one[0]?.points[0]?.area).toBeCloseTo(all[1]!.points[0]!.area!);
  });
  test("no size column: no area", () => {
    const plain = scatterSeries({ rows, x: field("px"), series });
    expect(plain[0]?.points[0]?.area).toBeUndefined();
  });
  test("the tooltip has the label, x, the series value and the size", () => {
    expect(all[0]?.points[0]?.tip).toEqual(["<one>", "Price: <1>", "A: <10>", "Size: <1>"]);
  });
});
