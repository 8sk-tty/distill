// M3 T3b, combination charts and two axes (m3.md 3.10): `series[].type` / `series[].axis`, `axes`, and stacking per
// axis + type. react-dom/server draws no SVG (A2), so the rules live in a pure plan (`planSeries`) that the plot only
// renders; the plan is asserted here, and the drawn picture (axes on both sides, the tooltip) in e2e/tests/charts-ii.spec.ts.
import { describe, expect, test } from "bun:test";
import { THEME_COLORS } from "../src/blocks/chart/colors.ts";
import {
  axisOf,
  domainOf,
  isOneSided,
  planSeries,
  seriesFormatOf,
  type AxisPlan,
  type SeriesPlan,
} from "../src/blocks/chart/plan.ts";
import { readChartProps, withLineStacks } from "../src/blocks/chart/logic.ts";
import { chartTooltip } from "../src/blocks/chart/tooltip.tsx";
import { monthColumns, plotLabel, renderChart } from "./chart-render-helper.tsx";

const columns = [
  { key: "month", label: "月", type: "date" as const },
  {
    key: "sales",
    label: "売上",
    type: "number" as const,
    format: { style: "currency" as const, currency: "JPY" },
  },
  { key: "cost", label: "原価", type: "number" as const },
  { key: "rate", label: "率", type: "number" as const, format: { style: "percent" as const } },
];

const plan = (props: Record<string, unknown>, hidden: string[] = []): SeriesPlan =>
  planSeries({ cp: readChartProps({ x: "month", ...props }), hidden, columns });

describe("readChartProps: the new chart options", () => {
  test("reads series type / axis, axes, referenceLines and annotations", () => {
    const cp = readChartProps({
      chartType: "bar",
      x: "month",
      series: [
        { field: "sales", type: "bar" },
        { field: "rate", type: "line", axis: "secondary" },
      ],
      axes: {
        primary: { label: "売上", min: 0, max: 100 },
        secondary: { format: { style: "percent" } },
      },
      referenceLines: [
        { axis: "primary", value: 50, label: "目標", tone: "positive" },
        { value: 3 },
      ],
      annotations: [{ x: "2026-02-01", series: "sales", text: "キャンペーン" }],
    });
    expect(cp.series[1]).toMatchObject({ type: "line", axis: "secondary" });
    expect(cp.axes.primary).toMatchObject({ label: "売上", min: 0, max: 100 });
    expect(cp.axes.secondary?.format).toEqual({ style: "percent" });
    expect(cp.referenceLines[0]).toMatchObject({ axis: "primary", value: 50, tone: "positive" });
    // axis and tone default when absent
    expect(cp.referenceLines[1]).toMatchObject({ axis: "primary", value: 3, tone: "neutral" });
    expect(cp.annotations).toEqual([{ x: "2026-02-01", series: "sales", text: "キャンペーン" }]);
  });

  test("garbage is dropped instead of thrown at (the props type is unknown)", () => {
    const cp = readChartProps({
      chartType: "bar",
      x: "m",
      series: [],
      axes: "x",
      referenceLines: [null, { value: {} }, { value: Number.NaN }, { value: "a", axis: "x" }],
      annotations: [{ x: {}, text: "t" }, { x: 1 }, 7],
    });
    expect(cp.axes).toEqual({});
    expect(cp.referenceLines).toHaveLength(1);
    expect(cp.annotations).toEqual([]);
  });
});

describe("planSeries: kind of the chart", () => {
  test("no series type, no axis: the plain chart of the chartType", () => {
    expect(plan({ chartType: "line", series: [{ field: "sales" }, { field: "cost" }] }).kind).toBe(
      "line",
    );
  });
  test("a series with another type makes it a combination chart", () => {
    const p = plan({
      chartType: "bar",
      series: [{ field: "sales" }, { field: "cost", type: "line" }],
    });
    expect(p.kind).toBe("composed");
    expect(p.series.map((s) => s.kind)).toEqual(["bar", "line"]);
  });
  test("a secondary-axis series makes it a combination chart even with one kind", () => {
    const p = plan({
      chartType: "line",
      series: [{ field: "sales" }, { field: "rate", axis: "secondary" }],
    });
    expect(p.kind).toBe("composed");
  });
  test("every series with the same own type draws the plain chart of THAT type", () => {
    const p = plan({
      chartType: "bar",
      series: [
        { field: "sales", type: "line" },
        { field: "cost", type: "line" },
      ],
    });
    expect(p.kind).toBe("line");
  });
  test("hiding a series never swaps the chart class (decided from all configured series)", () => {
    const series = [{ field: "sales" }, { field: "cost", type: "line" }];
    expect(plan({ chartType: "bar", series }, ["cost"]).kind).toBe("composed");
    expect(plan({ chartType: "bar", series }, ["sales"]).kind).toBe("composed");
  });
});

describe("planSeries: axes", () => {
  const dual = {
    chartType: "bar",
    series: [{ field: "sales" }, { field: "rate", type: "line", axis: "secondary" }],
    axes: {
      primary: { label: "売上", min: 0, max: 200 },
      secondary: { label: "率", min: 0, max: 1 },
    },
  };
  test("both axes are drawn with their options", () => {
    const p = plan(dual);
    expect(p.axes.primary).toMatchObject({ id: "primary", label: "売上", min: 0, max: 200 });
    expect(p.axes.secondary).toMatchObject({ id: "secondary", label: "率", min: 0, max: 1 });
  });
  test("no secondary axis without a secondary series, even when axes.secondary is given", () => {
    const p = plan({
      chartType: "bar",
      series: [{ field: "sales" }],
      axes: { secondary: { label: "率" } },
    });
    expect(p.axes.secondary).toBeUndefined();
    expect(p.axes.primary).toBeDefined();
  });
  test("a switched-off secondary series takes its axis away", () => {
    const p = plan(dual, ["rate"]);
    expect(p.axes.secondary).toBeUndefined();
    expect(p.kind).toBe("composed");
  });
  test("the axis format: axes[...].format, else the format of the first DRAWN series on that axis", () => {
    // secondary: no axes format -> the series' column format (percent)
    const p = plan({ ...dual, axes: {} });
    expect(p.axes.primary?.format).toEqual({ style: "currency", currency: "JPY" });
    expect(p.axes.secondary?.format).toEqual({ style: "percent" });
    const own = plan({ ...dual, axes: { secondary: { format: { maximumFractionDigits: 2 } } } });
    expect(own.axes.secondary?.format).toEqual({ maximumFractionDigits: 2 });
    // the first series on the primary axis is hidden: its format is not kept
    const two = plan({ chartType: "bar", series: [{ field: "sales" }, { field: "cost" }] }, [
      "sales",
    ]);
    expect(two.axes.primary?.format).toBeUndefined();
  });
  test("a series format wins over the column format", () => {
    const cp = readChartProps({
      chartType: "bar",
      x: "month",
      series: [{ field: "sales", format: { style: "decimal" } }],
    });
    expect(seriesFormatOf(cp, columns, "sales")).toEqual({ style: "decimal" });
    expect(seriesFormatOf(cp, columns, "rate")).toEqual({ style: "percent" });
    expect(seriesFormatOf(cp, columns, "nope")).toBeUndefined();
  });
  test("axisOf: a series is on the primary axis unless it says secondary", () => {
    expect(axisOf({ field: "a" })).toBe("primary");
    expect(axisOf({ field: "a", axis: "secondary" })).toBe("secondary");
  });
});

describe("planSeries: stacking only within one axis and one type", () => {
  const series = [
    { field: "sales", type: "bar" },
    { field: "cost", type: "bar" },
    { field: "rate", type: "bar", axis: "secondary" },
    { field: "a", type: "area" },
    { field: "b", type: "area" },
  ];
  test("not stacked: no stack ids", () => {
    expect(plan({ chartType: "bar", series }).series.every((s) => s.stackId === undefined)).toBe(
      true,
    );
  });
  test("stacked bars and areas share a stack id per axis + type", () => {
    const ids = plan({ chartType: "bar", stacked: true, series }).series.map((s) => s.stackId);
    expect(ids).toEqual([
      "primary:bar",
      "primary:bar",
      "secondary:bar",
      "primary:area",
      "primary:area",
    ]);
  });
  test("lines are stacked by cumulative value, grouped per axis; only these read the cumulative key", () => {
    const p = plan({
      chartType: "line",
      stacked: true,
      series: [
        { field: "sales" },
        { field: "cost" },
        { field: "rate", axis: "secondary" },
        { field: "a", type: "bar" },
      ],
    });
    expect(p.lineStackGroups).toEqual([["sales", "cost"], ["rate"]]);
    expect(p.series.map((s) => s.dataKey)).toEqual([
      "__stack:sales",
      "__stack:cost",
      "__stack:rate",
      "a",
    ]);
    expect(p.series.map((s) => s.stackId)).toEqual([
      undefined,
      undefined,
      undefined,
      "primary:bar",
    ]);
  });
  test("a switched-off line series leaves its group (the rest re-stacks)", () => {
    const p = plan(
      { chartType: "line", stacked: true, series: [{ field: "sales" }, { field: "cost" }] },
      ["sales"],
    );
    expect(p.lineStackGroups).toEqual([["cost"]]);
    expect(p.series[0]).toMatchObject({ field: "sales", hidden: true });
  });
  test("withLineStacks adds one running total per group and keeps the own values", () => {
    const rows = [{ __x: "a", sales: 1, cost: 2, rate: 5 }];
    const out = withLineStacks(rows, [["sales", "cost"], ["rate"]]);
    expect(out[0]).toMatchObject({
      sales: 1,
      cost: 2,
      rate: 5,
      "__stack:sales": 1,
      "__stack:cost": 3,
      "__stack:rate": 5,
    });
  });
});

describe("the tooltip shows each series with its own format (also on the secondary axis)", () => {
  test("formatter reads the series field from the data key", () => {
    const el = chartTooltip({
      tier: "wide",
      formatX: String,
      formatValue: (v, field) => `${field}=${String(v)}`,
      colors: THEME_COLORS,
    });
    const formatter = (el.props as { formatter: (v: unknown, n: unknown, item: unknown) => string })
      .formatter;
    expect(formatter(0.5, "率", { dataKey: "rate", payload: { rate: 0.5, sales: 10 } })).toBe(
      "rate=0.5",
    );
    expect(formatter(30, "売上", { dataKey: "__stack:sales", payload: { sales: 10 } })).toBe(
      "sales=10",
    );
  });
});

describe("server render of a combination chart", () => {
  test("renders the plot wrapper with the names of the drawn series only", () => {
    const html = renderChart({
      target: "print",
      columns: monthColumns,
      hiddenSeries: ["cost"],
      props: {
        chartType: "bar",
        x: "month",
        series: [{ field: "sales" }, { field: "cost", type: "line" }],
      },
    });
    expect(html).toContain('data-distill-chart="bar"');
    expect(plotLabel(html)).toBe("売上");
  });
});

// The Y-axis domain handed to Recharts. A side the document did not give keeps Recharts' default behaviour: bars
// grow from zero and data below zero still fits. A given side is exact.
describe("domainOf", () => {
  const axis = (a: Partial<AxisPlan>): AxisPlan => ({ id: "primary", ...a }) as AxisPlan;
  const lower = (d: ReturnType<typeof domainOf>) => d[0] as (dataMin: number) => number;

  test("no bounds: from zero, the top stays automatic", () => {
    const d = domainOf(axis({}));
    expect(d[1]).toBe("auto");
    expect(typeof d[0]).toBe("function");
    expect(lower(d)(30)).toBe(0);
    expect(lower(d)(0)).toBe(0);
  });

  const upper = (d: ReturnType<typeof domainOf>) => d[1] as (dataMax: number) => number;

  test("only max, with data below zero: the minimum is a round number at or below the data (negatives not clipped)", () => {
    const d = domainOf(axis({ max: 100 }));
    expect(d[1]).toBe(100);
    // -37.3 .. 100 → steps of 50: the axis starts at -50, not at the raw -37.3
    expect(lower(d)(-37.3)).toBe(-50);
    expect(lower(d)(-50)).toBe(-50);
    expect(lower(d)(-51)).toBe(-100);
    // data from zero up: bars still grow from zero
    expect(lower(d)(30)).toBe(0);
  });

  test("only min: the minimum is exact, the top is a round number at or above the data", () => {
    const d = domainOf(axis({ min: 15 }));
    expect(d[0]).toBe(15);
    // 20 .. 87 → steps of 20: the top is 100, not the raw 87 and not a tick below 15
    expect(upper(d)(87)).toBe(100);
    expect(upper(d)(100)).toBe(100);
    expect(upper(domainOf(axis({ min: 105 })))(181)).toBe(200);
    expect(domainOf(axis({ min: 105 }))[0]).toBe(105);
  });

  test("only min, data not above it: the top stays above the minimum", () => {
    const top = upper(domainOf(axis({ min: 50 })))(20);
    expect(top).toBeGreaterThan(50);
  });

  test("both bounds are given: nothing is rounded", () => {
    expect(domainOf(axis({ min: 15, max: 87 }))).toEqual([15, 87]);
  });

  test("both bounds are kept exactly", () => {
    expect(domainOf(axis({ min: 0, max: 4 }))).toEqual([0, 4]);
    expect(domainOf(axis({ min: -5, max: 5 }))).toEqual([-5, 5]);
  });
});

// Recharts rounds the ticks of a domain with the `auto` keyword outward (and widens the domain past the author's
// bound), and gives a domain without it raw ticks. A one-sided axis therefore draws its own round domain and lets the
// scale pick round ticks inside it (`niceTicks: "none"`): see `domainOf`.
describe("isOneSided", () => {
  const axis = (a: Partial<AxisPlan>): AxisPlan => ({ id: "primary", ...a }) as AxisPlan;
  test("exactly one bound given", () => {
    expect(isOneSided(axis({ min: 1 }))).toBe(true);
    expect(isOneSided(axis({ max: 1 }))).toBe(true);
    expect(isOneSided(axis({ min: 0 }))).toBe(true);
    expect(isOneSided(axis({}))).toBe(false);
    expect(isOneSided(axis({ min: 0, max: 4 }))).toBe(false);
  });
});
