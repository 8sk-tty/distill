import { describe, expect, test } from "bun:test";
import { CHART_TYPES } from "@8sk-tty/distill-schema";
import {
  DEFAULT_SERIES_COLOR_COUNT,
  seriesColorCount,
  decideChartView,
  isInteractionMutation,
  isPainted,
  legendPlacement,
  maxVisibleTicks,
  measureZoomedAxisWidth,
  measureZoomedAxisWidths,
  printChartSize,
  printSizeKey,
  screenChartHeight,
  seriesColor,
  seriesLabel,
  shouldAnimate,
  thinTicks,
  thinValues,
  toFiniteNumber,
  toChartRows,
  stackDataKey,
  uniqueTickValues,
  withLineStack,
  xFormatterKind,
  yAxisClass,
  zoomedAxisWidth,
} from "../src/blocks/chart/logic.ts";
import { rechartsSupports } from "../src/blocks/chart/registry.ts";
import { PRINT_CHART } from "../src/internal/geometry.ts";
import type { DatasetState } from "../src/types.ts";

const inline = (
  rows: Record<string, string | number | boolean | null>[],
  status: "ready" | "empty" = "ready",
): DatasetState => ({
  kind: "inline",
  status,
  columns: [],
  rows,
  total: rows.length,
  sort: [],
  setSort: () => {},
});

describe("thinTicks", () => {
  test("handles 0 / 1 / 2 items", () => {
    expect(thinTicks(0, 4)).toEqual([]);
    expect(thinTicks(1, 4)).toEqual([0]);
    expect(thinTicks(2, 4)).toEqual([0, 1]);
    expect(thinTicks(2, 2)).toEqual([0, 1]);
  });
  test("keeps everything when it fits", () => {
    expect(thinTicks(4, 4)).toEqual([0, 1, 2, 3]);
    expect(thinTicks(3, 10)).toEqual([0, 1, 2]);
  });
  test("keeps first and last, evenly spaced, never more than maxVisible", () => {
    expect(thinTicks(12, 4)).toEqual([0, 4, 7, 11]);
    for (let count = 0; count <= 60; count++) {
      for (let max = 2; max <= 8; max++) {
        const t = thinTicks(count, max);
        expect(t.length).toBeLessThanOrEqual(max);
        if (count > 0) {
          expect(t[0]).toBe(0);
          expect(t[t.length - 1]).toBe(count - 1);
        }
        // strictly increasing, in range
        for (let i = 1; i < t.length; i++) expect(t[i]!).toBeGreaterThan(t[i - 1]!);
        // evenly spaced: neighbouring gaps differ by at most 1
        const gaps = t.slice(1).map((v, i) => v - t[i]!);
        if (gaps.length > 0) expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(1);
      }
    }
  });
  test("maxVisible below 2: 0 → none, 1 → the first only", () => {
    expect(thinTicks(10, 0)).toEqual([]);
    expect(thinTicks(10, -3)).toEqual([]);
    expect(thinTicks(10, 1)).toEqual([0]);
    expect(thinTicks(1, 1)).toEqual([0]);
  });
  test("non-finite input is treated as empty", () => {
    expect(thinTicks(Number.NaN, 4)).toEqual([]);
    expect(thinTicks(5, Number.NaN)).toEqual([]);
  });
  test("thinValues picks the values at those indices", () => {
    const labels = Array.from({ length: 12 }, (_, i) => `m${i}`);
    expect(thinValues(labels, 4)).toEqual(["m0", "m4", "m7", "m11"]);
    expect(thinValues([], 4)).toEqual([]);
  });
});

describe("print size", () => {
  test("flow width maps to its key", () => {
    expect(printSizeKey({ kind: "flow", width: "full" })).toBe("full");
    expect(printSizeKey({ kind: "flow", width: "half" })).toBe("half");
  });
  test("grid span falls back: <= 6 columns is half, wider is full", () => {
    expect(printSizeKey({ kind: "grid", span: 1 })).toBe("half");
    expect(printSizeKey({ kind: "grid", span: 6 })).toBe("half");
    expect(printSizeKey({ kind: "grid", span: 7 })).toBe("full");
    expect(printSizeKey({ kind: "grid", span: 12 })).toBe("full");
  });
  test("sizes come from PRINT_CHART, never hard-coded", () => {
    expect(printChartSize({ kind: "flow", width: "full" })).toEqual(PRINT_CHART.full);
    expect(printChartSize({ kind: "flow", width: "half" })).toEqual(PRINT_CHART.half);
    expect(printChartSize({ kind: "grid", span: 4 })).toEqual(PRINT_CHART.half);
    expect(printChartSize({ kind: "grid", span: 12 })).toEqual(PRINT_CHART.full);
  });
});

describe("series colours", () => {
  test("cycle var(--ds-series-1..8) by series index (the default preset has 8), no hex", () => {
    expect(DEFAULT_SERIES_COLOR_COUNT).toBe(8);
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((i) => seriesColor(i))).toEqual([
      "var(--ds-series-1)",
      "var(--ds-series-2)",
      "var(--ds-series-3)",
      "var(--ds-series-4)",
      "var(--ds-series-5)",
      "var(--ds-series-6)",
      "var(--ds-series-7)",
      "var(--ds-series-8)",
    ]);
    expect(seriesColor(8)).toBe("var(--ds-series-1)");
    expect(seriesColor(17)).toBe("var(--ds-series-2)");
    for (let i = 0; i < 30; i++) expect(seriesColor(i)).toMatch(/^var\(--ds-series-[1-8]\)$/);
  });
  test("cycle over the document palette's length when it has one", () => {
    expect(seriesColorCount(undefined)).toBe(8);
    expect(seriesColorCount([])).toBe(8);
    expect(seriesColorCount(["#111", "#222", "#333"])).toBe(3);
    expect(seriesColor(3, 3)).toBe("var(--ds-series-1)");
    expect(seriesColor(4, 3)).toBe("var(--ds-series-2)");
    expect(seriesColor(11, 12)).toBe("var(--ds-series-12)");
  });
  test("never negative or fractional", () => {
    expect(seriesColor(-1)).toBe("var(--ds-series-1)");
    expect(seriesColor(2.7)).toBe("var(--ds-series-3)");
  });
});

describe("shouldAnimate", () => {
  const cases: [Parameters<typeof shouldAnimate>[0], boolean][] = [
    [{ mode: "dashboard", target: "screen", reducedMotion: false }, true],
    [{ mode: "dashboard", target: "screen", reducedMotion: true }, false],
    [{ mode: "report", target: "screen", reducedMotion: false }, false],
    [{ mode: "report", target: "screen", reducedMotion: true }, false],
    [{ mode: "dashboard", target: "print", reducedMotion: false }, false],
    [{ mode: "report", target: "print", reducedMotion: false }, false],
    [{ mode: "slides", target: "screen", reducedMotion: false }, false],
  ];
  for (const [input, expected] of cases) {
    test(`${input.mode} / ${input.target} / reducedMotion=${input.reducedMotion} → ${expected}`, () => {
      expect(shouldAnimate(input)).toBe(expected);
    });
  }
});

describe("x formatter choice", () => {
  test("by column type", () => {
    expect(xFormatterKind("date")).toBe("date");
    expect(xFormatterKind("datetime")).toBe("datetime");
    expect(xFormatterKind("number")).toBe("number");
    expect(xFormatterKind("string")).toBe("text");
    expect(xFormatterKind("boolean")).toBe("text");
    expect(xFormatterKind(undefined)).toBe("text");
  });
});

describe("decideChartView (what the block shows and settles with)", () => {
  const rows = [{ m: "a", v: 1 }];
  test("unsupported chartType → error, even with good data", () => {
    for (const t of ["radar", "treemap", ""]) {
      expect(decideChartView({ chartType: t, data: inline(rows) })).toEqual({
        view: "error",
        reason: "unsupported",
        settle: "error",
      });
    }
  });
  test("without the drawing code, only what would be a chart becomes the note", () => {
    const view = (rows: { a: number }[], more = {}) =>
      decideChartView({ chartType: "bar", data: inline(rows), drawingNotLoaded: true, ...more })
        .view;
    expect(view([{ a: 1 }])).toBe("not-loaded");
    expect(view([])).toBe("empty");
    expect(view([{ a: 1 }], { allHidden: true })).toBe("all-hidden");
    expect(view([{ a: 1 }], { tooManyPoints: true })).toBe("too-many-points");
  });
  test("undefined data / loading → loading, no settle", () => {
    expect(decideChartView({ chartType: "bar", data: undefined })).toEqual({
      view: "loading",
      settle: undefined,
    });
    const loading: DatasetState = {
      kind: "print",
      status: "loading",
      columns: [],
      rows: [],
      total: 0,
      omitted: 0,
      complete: true,
    };
    expect(decideChartView({ chartType: "bar", data: loading })).toEqual({
      view: "loading",
      settle: undefined,
    });
  });
  test("status error → error", () => {
    const err: DatasetState = {
      kind: "print",
      status: "error",
      columns: [],
      rows: [],
      total: 0,
      omitted: 0,
      complete: true,
    };
    expect(decideChartView({ chartType: "line", data: err })).toEqual({
      view: "error",
      reason: "data",
      settle: "error",
    });
  });
  test("ref data (parser should have rejected it) → error", () => {
    const ref: DatasetState = {
      kind: "ref",
      status: "ready",
      columns: [],
      total: 10,
      sort: [],
      setSort: () => {},
      getRow: () => ({ state: "pending" }),
      ensureRange: () => {},
      retry: () => {},
    };
    expect(decideChartView({ chartType: "bar", data: ref })).toEqual({
      view: "error",
      reason: "data",
      settle: "error",
    });
  });
  test("empty status or zero rows → empty", () => {
    expect(decideChartView({ chartType: "area", data: inline([], "empty") })).toEqual({
      view: "empty",
      settle: "empty",
    });
    expect(decideChartView({ chartType: "area", data: inline([]) })).toEqual({
      view: "empty",
      settle: "empty",
    });
  });
  test("inline and print rows → chart (settles after paint, so no settle yet)", () => {
    expect(decideChartView({ chartType: "bar", data: inline(rows) })).toEqual({
      view: "chart",
      settle: undefined,
    });
    const print: DatasetState = {
      kind: "print",
      status: "ready",
      columns: [],
      rows,
      total: 1,
      omitted: 0,
      complete: true,
    };
    expect(decideChartView({ chartType: "line", data: print })).toEqual({
      view: "chart",
      settle: undefined,
    });
  });
  test("the built-in adapter's chart types", () => {
    expect(
      ["bar", "line", "area", "pie", "donut", "heatmap", "funnel", "waterfall", "scatter"].every(
        rechartsSupports,
      ),
    ).toBe(true);
    expect(["radar", "", "BAR"].some(rechartsSupports)).toBe(false);
  });
  // `unsupported_chart_type` needs a schema chartType that no adapter draws; any other string fails the schema first.
  test("draws every chart type of the schema", () => {
    expect(CHART_TYPES.filter((t) => !rechartsSupports(t))).toEqual([]);
  });
});

describe("series label and rows", () => {
  const columns = [
    { key: "month", label: "月", type: "date" as const },
    { key: "sales", label: "売上", type: "number" as const },
    { key: "new", type: "number" as const },
  ];
  test("label: explicit > column label > key", () => {
    expect(seriesLabel({ field: "sales", label: "Sales" }, columns)).toBe("Sales");
    expect(seriesLabel({ field: "sales" }, columns)).toBe("売上");
    expect(seriesLabel({ field: "new" }, columns)).toBe("new");
    expect(seriesLabel({ field: "nope" }, columns)).toBe("nope");
  });
  test("toChartRows keeps order, maps non-numbers to null", () => {
    const out = toChartRows(
      [
        { month: "2026-01-01", sales: 10, new: "x" },
        { month: "2026-02-01", sales: null, new: 3 },
        { month: "2026-03-01", sales: Number.NaN, new: true },
      ],
      "month",
      ["sales", "new"],
    );
    expect(out).toEqual([
      { __x: "2026-01-01", sales: 10, new: null },
      { __x: "2026-02-01", sales: null, new: 3 },
      { __x: "2026-03-01", sales: null, new: null },
    ]);
  });
});

describe("tier-dependent layout", () => {
  test("legend goes below the plot on narrow screens, above otherwise", () => {
    expect(legendPlacement("narrow")).toBe("bottom");
    expect(legendPlacement("medium")).toBe("top");
    expect(legendPlacement("wide")).toBe("top");
    expect(legendPlacement("print")).toBe("top");
  });
  test("ticks are thinned on narrow only", () => {
    expect(maxVisibleTicks("narrow")).toBeGreaterThanOrEqual(2);
    expect(maxVisibleTicks("narrow")).toBeLessThanOrEqual(5);
    expect(maxVisibleTicks("medium")).toBeUndefined();
    expect(maxVisibleTicks("wide")).toBeUndefined();
    expect(maxVisibleTicks("print")).toBeUndefined();
  });
  test("screen height is positive for every tier and does not grow on narrow", () => {
    for (const t of ["narrow", "medium", "wide", "print"] as const)
      expect(screenChartHeight(t)).toBeGreaterThan(100);
    expect(screenChartHeight("narrow")).toBeLessThanOrEqual(screenChartHeight("wide"));
  });
});

describe("isPainted (structural DOM probe)", () => {
  type FakeEl = {
    getBoundingClientRect(): { width: number };
    querySelectorAll(sel: string): { length: number };
  };
  const el = (width: number, groups: number, shapes: number): FakeEl => ({
    getBoundingClientRect: () => ({ width }),
    querySelectorAll: (sel: string) => ({
      length: /rectangle|-curve|-area-area/.test(sel) ? shapes : groups,
    }),
  });
  const probe = (
    svg: FakeEl | null,
    series: number,
    expectShapes: boolean,
    chartType: "bar" | "line" | "area" = "bar",
  ) => isPainted({ querySelector: () => svg as never }, chartType, series, expectShapes);
  test("needs an svg wider than 0", () => {
    expect(probe(null, 1, true)).toBe(false);
    expect(probe(el(0, 1, 3), 1, true)).toBe(false);
    expect(probe(el(300, 1, 3), 1, true)).toBe(true);
  });
  test("needs one series group per series", () => {
    expect(probe(el(300, 1, 3), 2, true)).toBe(false);
    expect(probe(el(300, 2, 3), 2, true)).toBe(true);
  });
  test("shapes are only required when the data has points", () => {
    expect(probe(el(300, 1, 0), 1, true)).toBe(false);
    expect(probe(el(300, 1, 0), 1, false)).toBe(true);
  });
});

describe("tick values (thinning by index over unique, non-empty x values)", () => {
  test("drops null / undefined / empty and repeats, keeps order", () => {
    expect(uniqueTickValues(["a", null, "b", "a", "", undefined, "c", "b"])).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(uniqueTickValues([1, 1, 2, 3, 3])).toEqual([1, 2, 3]);
    expect(uniqueTickValues([null, undefined, ""])).toEqual([]);
    expect(uniqueTickValues([])).toEqual([]);
  });
  test("thinning the unique values never yields duplicate or empty ticks, keeps first and last, at most max", () => {
    const xs = ["a", "a", null, "b", "b", "c", "", "d", "d", "e", "f", "f", "g", "h", "i", "j"];
    const ticks = thinValues(uniqueTickValues(xs), 4);
    expect(ticks).toEqual(["a", "d", "g", "j"]);
    expect(new Set(ticks).size).toBe(ticks.length);
    expect(ticks.every((t) => t !== "" && t !== null)).toBe(true);
    // a single repeated value is one tick, not many
    expect(thinValues(uniqueTickValues(["x", "x", "x", "x", "x", "x"]), 4)).toEqual(["x"]);
    // all empty: no ticks
    expect(thinValues(uniqueTickValues([null, "", null]), 4)).toEqual([]);
  });
});

describe("toFiniteNumber (x formatter NaN guard)", () => {
  test("finite numbers and numeric strings pass", () => {
    expect(toFiniteNumber(3)).toBe(3);
    expect(toFiniteNumber(0)).toBe(0);
    expect(toFiniteNumber("2.5")).toBe(2.5);
  });
  test("NaN, Infinity, empty / blank / non-numeric strings and other types are rejected", () => {
    for (const v of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      "",
      "  ",
      "abc",
      "1x",
      null,
      undefined,
      true,
      {},
    ])
      expect(toFiniteNumber(v)).toBeUndefined();
  });
});

describe("isInteractionMutation (pointer moves must not restart the quiet timer)", () => {
  const el = (inside: boolean) => ({ closest: () => (inside ? {} : null) });
  test("target inside the tooltip / cursor is an interaction", () => {
    expect(isInteractionMutation({ target: el(true) })).toBe(true);
  });
  test("a change that only adds or removes tooltip / cursor elements is an interaction", () => {
    expect(
      isInteractionMutation({ target: el(false), addedNodes: [el(true)], removedNodes: [] }),
    ).toBe(true);
    expect(
      isInteractionMutation({
        target: el(false),
        addedNodes: [],
        removedNodes: [el(true), el(true)],
      }),
    ).toBe(true);
  });
  test("a Text node (tooltip text changes are characterData mutations) is resolved to its parent element", () => {
    const text = (inside: boolean) => ({ nodeType: 3, parentElement: el(inside) });
    expect(isInteractionMutation({ target: text(true) })).toBe(true);
    expect(isInteractionMutation({ target: text(false) })).toBe(false);
    // a detached Text node has no parent: not an interaction, and it must not throw
    expect(isInteractionMutation({ target: { nodeType: 3, parentElement: null } })).toBe(false);
    expect(isInteractionMutation({ target: el(false), addedNodes: [text(true)] })).toBe(true);
  });
  test("a change to the chart itself is not", () => {
    expect(isInteractionMutation({ target: el(false) })).toBe(false);
    expect(isInteractionMutation({ target: el(false), addedNodes: [el(true), el(false)] })).toBe(
      false,
    );
    expect(isInteractionMutation({ target: {} })).toBe(false);
  });
});

describe("withLineStack (stacked line charts)", () => {
  const rows = [
    { __x: "a", s1: 1, s2: 2, s3: 3 },
    { __x: "b", s1: null, s2: 5, s3: 1 },
    { __x: "c", s1: 4, s2: null, s3: 2 },
    { __x: "d", s1: null, s2: null, s3: null },
  ];
  const out = withLineStack(rows, ["s1", "s2", "s3"]);
  test("running total in series order, under the stack key", () => {
    expect(out[0]).toMatchObject({
      [stackDataKey("s1")]: 1,
      [stackDataKey("s2")]: 3,
      [stackDataKey("s3")]: 6,
    });
  });
  test("a null stays a gap and does not contribute to the series above", () => {
    expect(out[1]).toMatchObject({
      [stackDataKey("s1")]: null,
      [stackDataKey("s2")]: 5,
      [stackDataKey("s3")]: 6,
    });
    expect(out[2]).toMatchObject({
      [stackDataKey("s1")]: 4,
      [stackDataKey("s2")]: null,
      [stackDataKey("s3")]: 6,
    });
    expect(out[3]).toMatchObject({
      [stackDataKey("s1")]: null,
      [stackDataKey("s2")]: null,
      [stackDataKey("s3")]: null,
    });
  });
  test("own values are kept (the tooltip shows them) and the input is not changed", () => {
    expect(out.map((r) => [r.s1, r.s2, r.s3])).toEqual(rows.map((r) => [r.s1, r.s2, r.s3]));
    expect(out.map((r) => r.__x)).toEqual(["a", "b", "c", "d"]);
    expect(rows[0]).toEqual({ __x: "a", s1: 1, s2: 2, s3: 3 });
    expect(Object.keys(rows[0]!)).toHaveLength(4);
  });
  test("no series / no rows", () => {
    expect(withLineStack([], ["s1"])).toEqual([]);
    expect(withLineStack([{ __x: "a" }], [])).toEqual([{ __x: "a" }]);
  });
});

describe("zoomedAxisWidth: the y axis of a chart inside a CSS zoom", () => {
  // `layout` is the label in SVG units (getBBox), `painted` on screen (getBoundingClientRect).
  const tick = (layout: number, zoom: number) => ({ layout, painted: layout * zoom });
  test("zoomed out: the widest label in SVG units plus the tick gap, rounded up", () => {
    expect(zoomedAxisWidth([tick(20, 0.65), tick(49.2, 0.65), tick(35, 0.65)])).toBe(58);
  });
  test("not zoomed (or zoomed in): the automatic width is right", () => {
    expect(zoomedAxisWidth([tick(49.2, 1)])).toBeUndefined();
    expect(zoomedAxisWidth([tick(49.2, 0.995)])).toBeUndefined();
    expect(zoomedAxisWidth([tick(49.2, 1.5)])).toBeUndefined();
  });
  test("no labels, or labels that take no room: nothing to correct", () => {
    expect(zoomedAxisWidth([])).toBeUndefined();
    expect(zoomedAxisWidth([{ layout: 0, painted: 0 }])).toBeUndefined();
  });
});

describe("measureZoomedAxisWidth: reading the rendered tick labels", () => {
  const tick = (layout: number, zoom: number) => ({
    getBBox: () => ({ width: layout }),
    getBoundingClientRect: () => ({ width: layout * zoom }),
  });
  test("measures the labels", () => {
    expect(measureZoomedAxisWidth([tick(20, 0.65), tick(49.2, 0.65)])).toBe(58);
  });
  // Some browsers (older Firefox) throw from getBBox() on SVG text that is not rendered.
  test("getBBox throws on any label: the width stays automatic", () => {
    const hidden = {
      getBBox: (): { width: number } => {
        throw new Error("NS_ERROR_FAILURE");
      },
      getBoundingClientRect: () => ({ width: 0 }),
    };
    expect(measureZoomedAxisWidth([tick(20, 0.65), hidden])).toBeUndefined();
  });
});

describe("measureZoomedAxisWidths: one width per Y axis (a two-axis chart in print)", () => {
  const tick = (layout: number, zoom: number) => ({
    getBBox: () => ({ width: layout }),
    getBoundingClientRect: () => ({ width: layout * zoom }),
  });
  /** A plot whose tick labels are found per selector, like the DOM: the query names the axis. */
  const plotWith = (byAxis: Record<string, ReturnType<typeof tick>[]>) => ({
    querySelectorAll: (selector: string) => {
      const hit = Object.entries(byAxis).find(([id]) => selector.endsWith(`.${yAxisClass(id)}`));
      return hit?.[1] ?? [];
    },
  });

  test("each axis gets the width of its own widest label, not the widest of both", () => {
    const plot = plotWith({
      primary: [tick(70, 0.65), tick(52, 0.65)],
      secondary: [tick(18, 0.65), tick(12, 0.65)],
    });
    expect(measureZoomedAxisWidths(plot, ["primary", "secondary"])).toEqual({
      primary: 78,
      secondary: 26,
    });
  });
  test("an axis that is not zoomed, or has no labels, has no entry (its width stays automatic)", () => {
    const plot = plotWith({ primary: [tick(70, 0.65)], secondary: [tick(18, 1)] });
    expect(measureZoomedAxisWidths(plot, ["primary", "secondary"])).toEqual({ primary: 78 });
    expect(measureZoomedAxisWidths(plotWith({}), ["primary", "secondary"])).toEqual({});
  });
  test("only the axes asked for are read", () => {
    const plot = plotWith({ primary: [tick(70, 0.65)], secondary: [tick(18, 0.65)] });
    expect(measureZoomedAxisWidths(plot, ["secondary"])).toEqual({ secondary: 26 });
  });
});
