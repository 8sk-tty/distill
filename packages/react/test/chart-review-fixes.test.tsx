// Edge cases of the M4 chart types (m4.md 3.9): annotations on waterfall and scatter, what is written above a
// waterfall bar, funnel stages of zero or without a value, and heatmap labels that do not fit. The pure rules are
// tested directly; placement in the SVG is in e2e (react-dom/server draws none).
import { describe, expect, test } from "bun:test";
import * as heat from "../src/blocks/chart/adapters/heatmap-logic.ts";
import * as models from "../src/blocks/chart/adapters/models.ts";
import type { ResolvedField } from "../src/blocks/chart/adapter.ts";
import { readChartProps, toChartRows } from "../src/blocks/chart/logic.ts";
import { planMarks, planSeries } from "../src/blocks/chart/plan.ts";
import { getMessages } from "../src/i18n/index.ts";
import { renderChart } from "./chart-render-helper.tsx";

function marks(
  props: Record<string, unknown>,
  rows: Record<string, unknown>[],
  totals?: boolean[],
) {
  const cp = readChartProps({ x: "x", ...props });
  const series = planSeries({ cp, hidden: [], columns: [] });
  const fields = cp.series.map((s) => s.field);
  return planMarks({
    cp,
    series,
    rows: toChartRows(rows as never, cp.x, fields),
    ...(totals ? { totals } : {}),
  });
}

describe("waterfall annotations sit on the bar's top, and the bounds are checked there", () => {
  const rows = [
    { x: "Start", change: 1000 },
    { x: "New", change: 320 },
    { x: "Churn", change: -180 },
  ];
  const note = (x: string, axes: Record<string, unknown> = {}) =>
    marks(
      {
        chartType: "waterfall",
        series: [{ field: "change" }],
        axes,
        annotations: [{ x, series: "change", text: "t" }],
      },
      rows,
      [true, false, false],
    ).annotations.map((a) => a.y);

  test("the y of the mark is the top of the bar, for an increase and a decrease", () => {
    expect(note("New")).toEqual([1320]);
    expect(note("Churn")).toEqual([1320]);
  });
  test("a min above the increment does not drop a mark whose bar top is visible", () => {
    expect(note("New", { primary: { min: 800 } })).toEqual([1320]);
  });
  test("a max below the bar top drops the mark, though the increment is under it", () => {
    expect(note("New", { primary: { max: 1200 } })).toEqual([]);
  });
  test("on a late bar of more rows than a call takes as arguments", () => {
    const many = Array.from({ length: 1_000_000 }, (_, i) => ({ x: `r${i}`, change: 1 }));
    const planned = marks(
      {
        chartType: "waterfall",
        series: [{ field: "change" }],
        annotations: [{ x: "r999999", series: "change", text: "t" }],
      },
      many,
    );
    expect(planned.annotations.map((a) => a.y)).toEqual([1_000_000]);
  });
  test("more annotations do not read every row again", () => {
    const readsWith = (count: number) => {
      let reads = 0;
      const cp = readChartProps({
        x: "x",
        chartType: "waterfall",
        series: [{ field: "change" }],
        annotations: Array.from({ length: count }, (_, i) => ({
          x: `r${i}`,
          series: "change",
          text: "t",
        })),
      });
      const counted = toChartRows(
        Array.from({ length: 1_000 }, (_, i) => ({ x: `r${i}`, change: 1 })) as never,
        cp.x,
        ["change"],
      ).map(
        (row) =>
          new Proxy(row, {
            get(target, key, receiver) {
              if (key === "change") reads += 1;
              return Reflect.get(target, key, receiver);
            },
          }),
      );
      const series = planSeries({ cp, hidden: [], columns: [] });
      expect(planMarks({ cp, series, rows: counted }).annotations).toHaveLength(count);
      return reads;
    };
    // One more read for each annotation's own row at most, not 1,000.
    expect(readsWith(20) - readsWith(1)).toBeLessThan(100);
  });
});

describe("waterfallPlacement: what is written above a bar, and how far an annotation is lifted", () => {
  const bar = { base: 1000, delta: 320, valueText: "+320", cumulativeText: "1,320" };
  const place = (extra: Record<string, unknown> = {}, bounds = {}, slot = 200) =>
    (models as any).waterfallPlacement({ ...bar, ...extra }, bounds, slot);

  test("both labels at the bar's top; the annotation goes above both", () => {
    expect(place()).toEqual({ at: 1320, value: "+320", cumulative: "1,320", lift: 34 });
  });
  test("only the increment: a smaller lift; nothing written: none", () => {
    expect(place({ cumulativeText: undefined }).lift).toBe(20);
    expect(place({}, {}, 5)).toEqual({
      at: 1320,
      value: undefined,
      cumulative: undefined,
      lift: 0,
    });
  });
  test("a bar cut by max keeps its labels at the plot's top edge", () => {
    expect(place({}, { max: 1200 }).at).toBe(1200);
    expect(place({}, { max: 1200 }).value).toBe("+320");
  });
  test("a bar wholly outside the bounds has no labels", () => {
    for (const bounds of [{ max: 900 }, { min: 1400 }])
      expect(place({}, bounds)).toEqual({
        at: undefined,
        value: undefined,
        cumulative: undefined,
        lift: 0,
      });
  });
});

describe("scatter annotations", () => {
  test("stacked is ignored: the mark is at the point", () => {
    const m = marks(
      {
        chartType: "scatter",
        stacked: true,
        series: [{ field: "b" }, { field: "c" }],
        annotations: [{ x: 1, series: "c", text: "t" }],
      },
      [{ x: 1, b: 2, c: 5 }],
    );
    expect(m.annotations.map((a) => a.y)).toEqual([5]);
  });
  test("a stacked line chart still adds up", () => {
    const m = marks(
      {
        chartType: "line",
        stacked: true,
        series: [{ field: "b" }, { field: "c" }],
        annotations: [{ x: 1, series: "c", text: "t" }],
      },
      [{ x: 1, b: 2, c: 5 }],
    );
    expect(m.annotations.map((a) => a.y)).toEqual([7]);
  });
  const shared = [
    { x: 10, a: 3, b: null },
    { x: 10, a: null, b: 5 },
  ];
  const onB = (rows: Record<string, unknown>[]) =>
    marks(
      {
        chartType: "scatter",
        series: [{ field: "a" }, { field: "b" }],
        annotations: [{ x: 10, series: "b", text: "t" }],
      },
      rows,
    );
  test("among rows with the same x, the first with a value for the series", () => {
    expect(onB(shared).annotations.map((a) => a.y)).toEqual([5]);
    expect(onB(shared).unmatched).toEqual([]);
  });
  test("unmatched when no row of that x has one", () => {
    expect(onB(shared.slice(0, 1)).unmatched).toEqual([0]);
  });
});

const field = (key: string): ResolvedField => ({
  key,
  label: key,
  type: undefined,
  format: (v) => (v === null || v === undefined ? "-" : String(v)),
});
const stagesOf = (rows: Record<string, unknown>[]) =>
  models.funnelStages({
    rows: rows as never,
    x: field("step"),
    series: field("n"),
    conversion: field("rate"),
  });

describe("funnel stages of zero or without a value", () => {
  test("a zero stage keeps its name and value; a null rate under it writes nothing", () => {
    const stages = stagesOf([
      { step: "Visit", n: 1000, rate: null },
      { step: "Trial", n: 0, rate: 0 },
      { step: "Paid", n: 0, rate: null },
    ]);
    expect(stages.map((s) => [s.name, s.valueText, s.conversionText])).toEqual([
      ["Visit", "1000", undefined],
      ["Trial", "0", "0"],
      ["Paid", "0", undefined],
    ]);
  });
  test("null and negative rows are reported as chart_value_skipped; zero is not", () => {
    const skipped = (models as any).funnelSkippedDiagnostic;
    const d = skipped("f", [{ n: 1 }, { n: 0 }, { n: null }, { n: -2 }], "n");
    expect(d).toMatchObject({
      code: "chart_value_skipped",
      field: ["props", "series", 0, "field"],
    });
    expect(d.message).toContain("2 rows");
    expect(skipped("f", [{ n: 0 }], "n")).toBeUndefined();
  });
  for (const [name, value] of [
    ["zero", 0],
    ["null", null],
  ] as const) {
    test(`a funnel with only ${name} stages is the empty state`, () => {
      const html = renderChart({
        props: { chartType: "funnel", x: "step", series: [{ field: "n" }] },
        columns: [
          { key: "step", label: "step", type: "string" },
          { key: "n", label: "n", type: "number" },
        ],
        rows: [{ step: "a", n: value }],
      });
      expect(html).toContain(getMessages("ja-JP").empty);
    });
  }
});

describe("heatmap labels", () => {
  const h = heat as any;
  test("a value is written only when the cell is large enough and the text fits its width", () => {
    expect(h.cellLabelShown("12", 30, 30)).toBe(true);
    expect(h.cellLabelShown("1,250,000", 50, 30)).toBe(false);
    expect(h.cellLabelShown("12", 27, 30)).toBe(false);
    expect(h.cellLabelShown("12", 30, 27)).toBe(false);
  });
  test("row labels are thinned only when rows are lower than the text", () => {
    expect(h.rowLabelInterval(5, 300)).toBe(0);
    expect(h.rowLabelInterval(40, 300)).toBe(2);
  });
  test("a printed row label is cut to its share of the width; a short one is not", () => {
    const long = "a".repeat(45);
    const cut = h.fitRowLabel(long, 343);
    expect(cut.endsWith("…")).toBe(true);
    expect(heat.shownWidth(cut)).toBeLessThanOrEqual(343 * 0.3);
    expect(h.fitRowLabel("Mon", 343)).toBe("Mon");
  });
});
