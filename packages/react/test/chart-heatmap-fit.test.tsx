// The heatmap's text and height rules (m4.md 3.9): a value or a row name that fits is written whole, and on screen the
// chart grows until every row is at least as high as a cell may be, up to a drawing height of 960 px. Cells only a few
// pixels wide or high have no outline.
import { describe, expect, test } from "bun:test";
import * as heat from "../src/blocks/chart/adapters/heatmap-logic.ts";
import { readChartProps, toChartRows } from "../src/blocks/chart/logic.ts";
import { planMarks, planSeries } from "../src/blocks/chart/plan.ts";
import { renderChart, type RenderChartOptions } from "./chart-render-helper.tsx";

describe("heatmap text fit", () => {
  test.each([
    ["12.5", 28],
    ["-4.2", 28],
    ["1,250", 32],
    ["12,500", 40],
  ])("%s is written in a cell %i px wide", (text, width) => {
    expect(heat.cellLabelShown(text, width, 30)).toBe(true);
  });
  test.each([
    ["1,250", 28],
    ["1,250,000", 50],
    ["100%", 28],
    ["WWWW", 40],
    ["水曜日", 30],
  ])("%s is left out of a cell %i px wide", (text, width) => {
    expect(heat.cellLabelShown(text, width, 30)).toBe(false);
  });
  test("a printed row name that fits its share of a half-width chart is whole", () => {
    for (const name of ["Fulfillment (EU)", "2025 Q3 (final)", "little list, list"])
      expect(heat.fitRowLabel(name, 343)).toBe(name);
  });
  test("a name that does not fit is still cut, full-width characters included", () => {
    for (const name of ["Manufacturing Warehouse West", "東京都千代田区丸の内一丁目"])
      expect(heat.fitRowLabel(name, 343).endsWith("…")).toBe(true);
  });
});

const columns = [
  { key: "day", label: "day", type: "string" },
  { key: "team", label: "team", type: "string" },
  { key: "n", label: "n", type: "number" },
];
const minHeight = (rows: number, extra: Partial<RenderChartOptions> = {}) => {
  const html = renderChart({
    props: { chartType: "heatmap", x: "day", y: "team", series: [{ field: "n" }] },
    columns,
    rows: Array.from({ length: rows }, (_, i) => ({ day: "Mon", team: `t${i}`, n: i })),
    ...extra,
  });
  return Number(/min-height:(\d+)px/.exec(html)?.[1] ?? Number.NaN);
};

describe("heatmap screen height", () => {
  test("few rows keep the height the chart has anyway", () => {
    expect(minHeight(5)).toBe(minHeight(1));
  });
  test("38 rows are each at least 24 px high, on top of what is not cell area", () => {
    expect(minHeight(38)).toBe(38 * 24 + 34);
  });
  test("the drawing is not made taller than 960 px", () => {
    expect([minHeight(39), minHeight(100)]).toEqual([960, 960]);
  });
  test("the cap never makes a figure lower than the height it has anyway", () => {
    expect(heat.heatmapScreenHeight(320, 100)).toBe(960);
    expect(heat.heatmapScreenHeight(1200, 100)).toBe(1200);
    expect(heat.heatmapScreenHeight(320, 1)).toBe(320);
  });
  test("rows of a capped drawing are lower than their labels, which are thinned", () => {
    expect(heat.rowLabelInterval(100, heat.heatmapScreenHeight(320, 100))).toBeGreaterThan(0);
  });
  test("slides keep their height", () => {
    expect(minHeight(100, { mode: "slides" })).toBe(minHeight(5, { mode: "slides" }));
  });
});

describe("heatmap cell outline", () => {
  test.each([
    [40, 24, true],
    [40, 4, true],
    [40, 3.9, false],
    [2, 24, false],
  ])("a cell of %f x %f px: outlined %p", (width, height, outlined) => {
    expect(heat.cellOutlined(width, height)).toBe(outlined);
  });
});

describe("annotation bounds check with float noise", () => {
  const drawn = (
    values: number[],
    bound: { min?: number; max?: number },
    at = values.length - 1,
  ) => {
    const cp = readChartProps({
      x: "x",
      chartType: "waterfall",
      series: [{ field: "v" }],
      axes: { primary: bound },
      annotations: [{ x: String(at), series: "v", text: "t" }],
    });
    const rows = values.map((v, i) => ({ x: String(i), v }));
    return planMarks({
      cp,
      series: planSeries({ cp, hidden: [], columns: [] }),
      rows: toChartRows(rows, "x", ["v"]),
    }).annotations.length;
  };
  test("0.1 + 0.2 is inside max 0.3", () => expect(drawn([0.1, 0.2], { max: 0.3 })).toBe(1));
  test("0.1 + 0.7 is inside min 0.8", () => expect(drawn([0.1, 0.7], { min: 0.8 })).toBe(1));
  test("a bar ending at zero is inside max 0", () =>
    expect(drawn([-0.3, 0.1, 0.2], { max: 0 })).toBe(1));
  test("a stack that adds up to zero is inside max 0", () => {
    const cp = readChartProps({
      x: "x",
      chartType: "bar",
      stacked: true,
      series: [{ field: "c" }, { field: "a" }, { field: "b" }, { field: "z" }],
      axes: { primary: { max: 0 } },
      annotations: [{ x: "0", series: "z", text: "t" }],
    });
    const rows = toChartRows([{ x: "0", a: 0.1, b: 0.2, c: -0.3, z: 0 }], "x", [
      "c",
      "a",
      "b",
      "z",
    ]);
    // the annotated series is last: its mark sits on the sum of all three
    const series = planSeries({ cp, hidden: [], columns: [] });
    expect(planMarks({ cp, series, rows }).annotations.length).toBe(1);
  });
  test("a huge value after the annotated bar does not widen its tolerance", () =>
    expect(drawn([12, 1e11], { max: 10 }, 0)).toBe(0));
  test("a huge running total before the annotated bar is part of what made its value", () =>
    expect(drawn([1e11, -1e11, 12], { max: 10 })).toBe(1));
  test("a value really above the max stays out", () =>
    expect(drawn([0.1, 0.200001], { max: 0.3 })).toBe(0));
  test("a value really below the min stays out", () =>
    expect(drawn([0.1, 0.699999], { min: 0.8 })).toBe(0));
});
