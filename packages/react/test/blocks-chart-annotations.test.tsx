// M3 T3b, reference lines and annotations (m3.md 3.10). The drawn marks are SVG (not rendered on a server, A2): the
// rules (what is drawn, in which number, what is unmatched) are the pure `planMarks`; the annotation list (visible
// below the figure at narrow widths, visually hidden elsewhere so assistive technology still gets the text) is plain
// HTML and is asserted on the server render; the picture itself is in e2e/tests/charts-ii.spec.ts.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { THEME_COLORS, TONE_COLOR } from "../src/blocks/chart/colors.ts";
import { readChartProps, toChartRows, withLineStacks } from "../src/blocks/chart/logic.ts";
import { bandShape, referenceLineElements } from "../src/blocks/chart/marks.tsx";
import {
  annotationUnmatchedDiagnostics,
  planMarks,
  planSeries,
  referenceLineLabel,
} from "../src/blocks/chart/plan.ts";
import { createFormatters } from "../src/i18n/index.ts";
import { monthColumns, monthRows, renderChart } from "./chart-render-helper.tsx";

const rowsOf = (fields: string[]) => toChartRows(monthRows, "month", fields);

const marks = (props: Record<string, unknown>, hidden: string[] = []) => {
  const cp = readChartProps({
    chartType: "line",
    x: "month",
    series: [{ field: "sales" }, { field: "cost" }],
    ...props,
  });
  const series = planSeries({ cp, hidden, columns: monthColumns });
  return planMarks({ cp, series, rows: rowsOf(cp.series.map((s) => s.field)) });
};

describe("planMarks: reference lines", () => {
  test("a y line inside the range is drawn, in the order given, with its tone", () => {
    const m = marks({
      referenceLines: [
        { axis: "primary", value: 8, tone: "positive", label: "目標" },
        { value: 5 },
      ],
    });
    expect(m.referenceLines.map((l) => [l.axis, l.value, l.tone, l.label])).toEqual([
      ["primary", 8, "positive", "目標"],
      ["primary", 5, "neutral", undefined],
    ]);
  });
  test("a value outside an explicit min / max is skipped, with no diagnostic", () => {
    const m = marks({
      axes: { primary: { min: 0, max: 20 } },
      referenceLines: [{ value: 25 }, { value: -1 }, { value: 20 }, { value: 0 }],
    });
    expect(m.referenceLines.map((l) => l.value)).toEqual([20, 0]);
    expect(m.unmatched).toEqual([]);
  });
  test("a secondary line needs a drawn secondary axis", () => {
    const withAxis = marks({
      series: [{ field: "sales" }, { field: "cost", axis: "secondary" }],
      referenceLines: [{ axis: "secondary", value: 3 }],
    });
    expect(withAxis.referenceLines).toHaveLength(1);
    const without = marks({ referenceLines: [{ axis: "secondary", value: 3 }] });
    expect(without.referenceLines).toEqual([]);
    const hiddenAxis = marks(
      {
        series: [{ field: "sales" }, { field: "cost", axis: "secondary" }],
        referenceLines: [{ axis: "secondary", value: 3 }],
      },
      ["cost"],
    );
    expect(hiddenAxis.referenceLines).toEqual([]);
  });
  test("a text value on a y axis is not a line (a number is the only value there)", () => {
    expect(marks({ referenceLines: [{ axis: "primary", value: "high" }] }).referenceLines).toEqual(
      [],
    );
    expect(
      marks({ referenceLines: [{ axis: "primary", value: "7" }] }).referenceLines,
    ).toHaveLength(1);
  });
  test("on a category axis an x line is drawn only on an x value that is in the rows, and keeps the row's own x", () => {
    const m = marks({
      referenceLines: [
        { axis: "x", value: "2026-02-01", label: "値上げ" },
        { axis: "x", value: "2026-12-31" },
      ],
    });
    expect(m.referenceLines.map((l) => [l.axis, l.value])).toEqual([["x", "2026-02-01"]]);
  });
  test("on a scatter an x line needs a number, not a row", () => {
    const at = (value: unknown) =>
      marks({ chartType: "scatter", referenceLines: [{ axis: "x", value }] }).referenceLines.map(
        (l) => [l.axis, l.value],
      );
    expect(at(120)).toEqual([["x", 120]]);
    expect(at("120")).toEqual([["x", 120]]);
    expect(at("high")).toEqual([]);
  });
  test("the default label is the value, formatted with the axis format (x: with the x format)", () => {
    const format = createFormatters({ locale: "en-US", meta: { title: "t" } as never });
    const line = {
      index: 0,
      axis: "primary" as const,
      value: 0.25,
      label: undefined,
      tone: "neutral" as const,
    };
    expect(
      referenceLineLabel(line, { format, axisFormat: { style: "percent" }, formatX: String }),
    ).toBe("25%");
    expect(
      referenceLineLabel(
        { ...line, label: "目標" },
        { format, axisFormat: undefined, formatX: String },
      ),
    ).toBe("目標");
    expect(
      referenceLineLabel(
        { ...line, axis: "x", value: "2026-02-01" },
        { format, axisFormat: undefined, formatX: (v) => `x:${String(v)}` },
      ),
    ).toBe("x:2026-02-01");
  });
});

describe("planMarks: annotations", () => {
  test("an annotation on a series sits at that series' value of the matching row", () => {
    const m = marks({ annotations: [{ x: "2026-02-01", series: "cost", text: "運賃" }] });
    expect(m.annotations).toEqual([
      { n: 1, index: 0, x: "2026-02-01", series: "cost", y: 5, axis: "primary", text: "運賃" },
    ]);
  });
  test("without a series it sits at the top of the band (no y)", () => {
    const m = marks({ annotations: [{ x: "2026-03-01", text: "最高" }] });
    expect(m.annotations[0]).toMatchObject({
      n: 1,
      x: "2026-03-01",
      y: undefined,
      series: undefined,
    });
  });
  test("numbers follow the order given and count only what is drawn", () => {
    const m = marks({
      annotations: [
        { x: "2026-01-01", text: "a" },
        { x: "2099-01-01", text: "unmatched" },
        { x: "2026-03-01", text: "c" },
      ],
    });
    expect(m.annotations.map((a) => [a.n, a.index])).toEqual([
      [1, 0],
      [2, 2],
    ]);
    expect(m.unmatched).toEqual([1]);
  });
  test("an x that is no row, or a series that is no series, or a gap in the series, is unmatched", () => {
    const m = marks({
      annotations: [
        { x: "2099-01-01", text: "no row" },
        { x: "2026-01-01", series: "ghost", text: "no series" },
        { x: "2026-01-01", series: "rate", text: "not a series of the chart" },
      ],
    });
    expect(m.annotations).toEqual([]);
    expect(m.unmatched).toEqual([0, 1, 2]);
    const gap = planMarks({
      cp: readChartProps({
        chartType: "line",
        x: "m",
        series: [{ field: "v" }],
        annotations: [{ x: "b", series: "v", text: "t" }],
      }),
      series: planSeries({
        cp: readChartProps({ chartType: "line", x: "m", series: [{ field: "v" }] }),
        hidden: [],
        columns: [],
      }),
      rows: toChartRows(
        [
          { m: "a", v: 1 },
          { m: "b", v: null },
        ],
        "m",
        ["v"],
      ),
    });
    expect(gap.unmatched).toEqual([0]);
  });
  test("a number x matches the row whose x prints the same", () => {
    const cp = readChartProps({
      chartType: "bar",
      x: "year",
      series: [{ field: "v" }],
      annotations: [{ x: 2025, text: "t" }],
    });
    const series = planSeries({ cp, hidden: [], columns: [] });
    const m = planMarks({
      cp,
      series,
      rows: toChartRows(
        [
          { year: 2024, v: 1 },
          { year: 2025, v: 2 },
        ],
        "year",
        ["v"],
      ),
    });
    expect(m.annotations.map((a) => a.x)).toEqual([2025]);
  });
  test("an annotation on a switched-off series is not drawn and not unmatched", () => {
    const m = marks({ annotations: [{ x: "2026-02-01", series: "cost", text: "t" }] }, ["cost"]);
    expect(m.annotations).toEqual([]);
    expect(m.unmatched).toEqual([]);
  });
  test("on a stacked series the mark sits on top of the stack of the series drawn up to it", () => {
    const stacked = marks({
      chartType: "bar",
      stacked: true,
      annotations: [{ x: "2026-02-01", series: "cost", text: "t" }],
    });
    expect(stacked.annotations[0]?.y).toBe(12 + 5);
    const withoutFirst = marks(
      {
        chartType: "bar",
        stacked: true,
        annotations: [{ x: "2026-02-01", series: "cost", text: "t" }],
      },
      ["sales"],
    );
    expect(withoutFirst.annotations[0]?.y).toBe(5);
  });
  test("an annotation on a secondary-axis series is on the secondary axis", () => {
    const m = marks({
      series: [{ field: "sales" }, { field: "cost", axis: "secondary" }],
      annotations: [{ x: "2026-01-01", series: "cost", text: "t" }],
    });
    expect(m.annotations[0]).toMatchObject({ axis: "secondary", y: 4 });
  });
  test("the rows with line stacking keep their own values for the mark", () => {
    const cp = readChartProps({
      chartType: "line",
      x: "month",
      stacked: true,
      series: [{ field: "sales" }, { field: "cost" }],
      annotations: [{ x: "2026-01-01", series: "cost", text: "t" }],
    });
    const series = planSeries({ cp, hidden: [], columns: monthColumns });
    const rows = withLineStacks(rowsOf(["sales", "cost"]), series.lineStackGroups);
    expect(planMarks({ cp, series, rows }).annotations[0]?.y).toBe(10 + 4);
  });
});

describe("planMarks: annotations against explicit axis bounds and against no rows", () => {
  const note = { x: "2026-02-01", series: "sales", text: "t" }; // sales is 12 there

  test("a mark above an explicit max is skipped, silently (like a reference line out of range)", () => {
    const m = marks({ axes: { primary: { max: 10 } }, annotations: [note] });
    expect(m.annotations).toEqual([]);
    expect(m.unmatched).toEqual([]);
  });
  test("a mark below an explicit min is skipped, silently", () => {
    const m = marks({ axes: { primary: { min: 20 } }, annotations: [note] });
    expect(m.annotations).toEqual([]);
    expect(m.unmatched).toEqual([]);
  });
  test("a mark on a bound, or inside it, is drawn", () => {
    expect(marks({ axes: { primary: { max: 12 } }, annotations: [note] }).annotations).toHaveLength(
      1,
    );
    expect(
      marks({ axes: { primary: { min: 0, max: 50 } }, annotations: [note] }).annotations,
    ).toHaveLength(1);
  });
  test("an axis without a bound on that side never skips (its domain follows the data)", () => {
    expect(marks({ annotations: [note] }).annotations).toHaveLength(1);
    expect(marks({ axes: { primary: { min: 0 } }, annotations: [note] }).annotations).toHaveLength(
      1,
    );
  });
  test("the stack's top is checked, not the series' own value", () => {
    // cost is 5 on its own (inside max 10) but 12 + 5 = 17 on top of sales
    const m = marks({
      chartType: "bar",
      stacked: true,
      axes: { primary: { max: 10 } },
      annotations: [{ x: "2026-02-01", series: "cost", text: "t" }],
    });
    expect(m.annotations).toEqual([]);
  });
  test("the bounds are the ones of the series' own axis", () => {
    const m = marks({
      series: [{ field: "sales" }, { field: "cost", axis: "secondary" }],
      axes: { primary: { max: 1 }, secondary: { max: 50 } },
      annotations: [
        { x: "2026-02-01", series: "cost", text: "secondary, inside" },
        { x: "2026-02-01", series: "sales", text: "primary, outside" },
      ],
    });
    expect(m.annotations.map((a) => [a.n, a.text])).toEqual([[1, "secondary, inside"]]);
  });
  test("numbers count only what is drawn", () => {
    const m = marks({
      axes: { primary: { max: 10 } },
      annotations: [note, { x: "2026-01-01", series: "sales", text: "kept" }],
    });
    expect(m.annotations.map((a) => [a.n, a.index])).toEqual([[1, 1]]);
  });
  test("a band (no series) has no y to compare, so it is kept whatever the bounds", () => {
    const m = marks({
      axes: { primary: { max: 1 } },
      annotations: [{ x: "2026-02-01", text: "b" }],
    });
    expect(m.annotations).toHaveLength(1);
  });
  test("no rows at all: nothing is unmatched (there is nothing to match against)", () => {
    const cp = readChartProps({
      chartType: "line",
      x: "month",
      series: [{ field: "sales" }],
      annotations: [
        { x: "2026-02-01", series: "sales", text: "a" },
        { x: "2026-02-01", text: "b" },
      ],
    });
    const series = planSeries({ cp, hidden: [], columns: monthColumns });
    expect(planMarks({ cp, series, rows: [] })).toEqual({
      referenceLines: [],
      annotations: [],
      anchorAxis: "primary",
      unmatched: [],
    });
  });
});

describe("referenceLineElements: a line the plan kept extends an open axis", () => {
  const format = createFormatters({ locale: "en-US", meta: { title: "t" } as never });
  const elements = (value: number, axes: Record<string, unknown> = {}) => {
    const cp = readChartProps({
      chartType: "bar",
      x: "month",
      series: [{ field: "sales" }],
      axes,
      referenceLines: [{ value }],
    });
    const series = planSeries({ cp, hidden: [], columns: monthColumns });
    const m = planMarks({ cp, series, rows: rowsOf(["sales"]) });
    const lines = m.referenceLines.map((l) => ({ ...l, color: TONE_COLOR[l.tone] }));
    return referenceLineElements(lines, {
      colors: THEME_COLORS,
      formatNumber: (v, spec) => format.number(v, spec),
      formatX: String,
      axisFormats: {},
      anchorAxis: "primary",
    });
  };
  const overflow = (el: unknown) => (el as { props: { ifOverflow: string } }).props.ifOverflow;

  test("a target above the data (sales 9..12, line at 100) is not discarded: the axis grows to it", () => {
    expect(overflow(elements(100)[0])).toBe("extendDomain");
  });
  test("with only a min or only a max given the open side still grows", () => {
    expect(overflow(elements(100, { primary: { min: 0 } })[0])).toBe("extendDomain");
    expect(overflow(elements(1, { primary: { max: 200 } })[0])).toBe("extendDomain");
  });
  test("outside an explicit bound the plan has already skipped it, so no element exists", () => {
    expect(elements(100, { primary: { max: 50 } })).toHaveLength(0);
  });
});

describe("annotationUnmatchedDiagnostics (chart_annotation_unmatched)", () => {
  const annotations = [
    { x: "a", text: "first note" },
    { x: "b", series: "sales", text: "second note" },
  ];
  test("none unmatched, none reported", () => {
    expect(annotationUnmatchedDiagnostics("c1", annotations, [])).toEqual([]);
  });
  test("one per unmatched annotation, each at its own field (the reporter drops repeats by code + path)", () => {
    const ds = annotationUnmatchedDiagnostics("c1", annotations, [0, 1]);
    expect(ds.map((d) => d.code)).toEqual([
      "chart_annotation_unmatched",
      "chart_annotation_unmatched",
    ]);
    expect(ds.map((d) => d.field)).toEqual([
      ["props", "annotations", 0],
      ["props", "annotations", 1],
    ]);
    expect(ds[1]?.message).toContain("c1");
    expect(ds[1]?.message).toContain("second note");
    expect(ds[1]?.message).toContain('"b"');
  });
});

describe("the annotation list (visible at narrow widths, visually hidden elsewhere)", () => {
  const props = {
    chartType: "line",
    x: "month",
    series: [{ field: "sales" }, { field: "cost" }],
    annotations: [
      { x: "2026-01-01", text: "開始" },
      { x: "2099-01-01", text: "どこにもない" },
      { x: "2026-03-01", series: "cost", text: "最高 <b>x</b>" },
    ],
  };
  const list = (html: string) =>
    /<div[^>]*data-distill-chart-annotations[^>]*>[\s\S]*?<\/ol>/.exec(html)?.[0];

  test("narrow: a numbered list of the drawn annotations, below the plot, headed with the label", () => {
    const html = renderChart({ props, tier: "narrow" });
    const l = list(html);
    expect(l).toBeDefined();
    expect(l).toContain("注釈");
    expect(
      [...l!.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((m) => m[1]?.replace(/<[^>]+>/g, "")),
    ).toEqual(["開始", expect.stringContaining("最高")]);
    expect(html.indexOf("data-distill-chart-plot")).toBeLessThan(
      html.indexOf("data-distill-chart-annotations"),
    );
  });
  test("the text is escaped (never HTML)", () => {
    const l = list(renderChart({ props, tier: "narrow" }))!;
    expect(l).not.toContain("<b>");
    expect(l).toContain("&lt;b&gt;");
  });
  test("English label", () => {
    expect(list(renderChart({ props, tier: "narrow", locale: "en-US" }))).toContain("Annotations");
  });
  // The figure is `role="img"`, so the SVG text inside it never reaches a screen reader: the list is always in the
  // DOM, and only visually hidden where the figure draws the text itself.
  const rootClass = (html: string) =>
    /<div[^>]*class="([^"]*)"[^>]*data-distill-chart-annotations|<div[^>]*data-distill-chart-annotations[^>]*class="([^"]*)"/
      .exec(html)
      ?.slice(1)
      .find(Boolean);
  const itemTexts = (html: string) =>
    [...list(html)!.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((m) =>
      m[1]?.replace(/<[^>]+>/g, ""),
    );

  test("narrow: the list is visible (not visually hidden)", () => {
    expect(rootClass(renderChart({ props, tier: "narrow" }))).not.toContain("ds:sr-only");
  });
  test("wide and medium: the text is drawn in the figure, and the list is there for assistive technology only", () => {
    for (const tier of ["wide", "medium"] as const) {
      const html = renderChart({ props, tier });
      expect(list(html)).toBeDefined();
      expect(rootClass(html)).toContain("ds:sr-only");
      expect(itemTexts(html)).toEqual(["開始", expect.stringContaining("最高")]);
    }
  });
  test("print: the printed figure carries the text, and the list is visually hidden", () => {
    const html = renderChart({ props, target: "print" });
    expect(list(html)).toBeDefined();
    expect(rootClass(html)).toContain("ds:sr-only");
  });
  test("narrow with nothing drawn: no list", () => {
    const html = renderChart({
      props: { ...props, annotations: [{ x: "2099-01-01", text: "x" }] },
      tier: "narrow",
    });
    expect(html).not.toContain("data-distill-chart-annotations");
  });
  test("pie / donut ignore annotations: no list", () => {
    const html = renderChart({
      props: {
        chartType: "pie",
        x: "month",
        series: [{ field: "sales" }],
        annotations: [{ x: "2026-01-01", text: "t" }],
      },
      tier: "narrow",
    });
    expect(html).not.toContain("data-distill-chart-annotations");
  });
});

// The band mark (an annotation with no series): Recharts hands the shape of a vertical ReferenceLine y1 = the bottom
// of the plot and y2 = the top, so the label has to hang from the smaller of the two, never from y1.
describe("bandShape: the label sits at the top of the band", () => {
  const render = (shape: { text?: string; n: number }, props: object) => {
    const Mark = bandShape({
      text: shape.text,
      n: shape.n,
      anchor: "middle",
      colors: THEME_COLORS,
    });
    return renderToStaticMarkup(<Mark {...props} />);
  };
  const textY = (html: string) => Number(/<text[^>]* y="([\d.]+)"/.exec(html)?.[1]);
  const badgeY = (html: string) => Number(/<circle[^>]* cy="([\d.]+)"/.exec(html)?.[1]);

  test("text label: just below the top end (y2), not at the bottom (y1)", () => {
    const html = render({ text: "最高", n: 1 }, { x1: 50, x2: 50, y1: 300, y2: 8 });
    expect(textY(html)).toBe(8 + 12);
  });
  test("number badge: just below the top end too", () => {
    const html = render({ n: 2 }, { x1: 50, x2: 50, y1: 300, y2: 8 });
    expect(badgeY(html)).toBe(8 + 10);
  });
  test("either order of y1 / y2 gives the same place", () => {
    const html = render({ text: "最高", n: 1 }, { x1: 50, x2: 50, y1: 8, y2: 300 });
    expect(textY(html)).toBe(8 + 12);
  });
  test("a missing coordinate draws nothing", () => {
    expect(render({ text: "x", n: 1 }, { x1: 50 })).not.toContain("<text");
  });
});
