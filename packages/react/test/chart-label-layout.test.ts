import { describe, expect, test } from "bun:test";
import {
  chartTexts,
  pieTexts,
  pointTexts,
  stepTexts,
  type LayoutFrame,
  type LayoutInput,
} from "../src/blocks/chart/label-layout.ts";

// Two categories of 200px each; on the y axis 0 is at 300 and 1 is 1px.
const PLOT = { x: 0, y: 20, width: 400, height: 280 };
const AT = { start: 0, middle: 100, end: 200 };
const frame: LayoutFrame = {
  plot: PLOT,
  x: (value, position) => (value === "a" ? 0 : value === "b" ? 200 : NaN) + AT[position],
  y: () => (value) => 300 - value,
};

type Series = LayoutInput["series"][number];
const series = (index: number, field: string, extra: Partial<Series> = {}): Series => ({
  index,
  field,
  dataKey: field,
  kind: "bar",
  axis: "primary",
  stackId: undefined,
  hidden: false,
  ...extra,
});
const input = (extra: Partial<LayoutInput>): LayoutInput => ({
  series: [],
  rows: [{ __x: "a", p: 100, q: 101, neg: -10 }],
  format: (_, value) => String(value),
  labelled: true,
  axes: { primary: {}, secondary: {} },
  annotations: [],
  numbered: false,
  references: [],
  width: 400,
  ...extra,
});
const values = (extra: Partial<LayoutInput>, at: LayoutFrame = frame) =>
  [...chartTexts(input(extra), at).values].map(([key, label]) => [key, label.x, label.y]);

describe("chartTexts: where a value label sits", () => {
  test("grouped bars: Recharts' slot of each series", () => {
    expect(values({ series: [series(0, "p"), series(1, "q")] })).toEqual([
      ["0:0", 74, 196],
      ["1:0", 126, 195],
    ]);
  });

  test("a bar is at most 48px wide, in the middle of its slot", () => {
    expect(values({ series: [series(0, "p")] })).toEqual([["0:0", 100, 196]]);
  });

  test("stacked bars share a slot: each value in the middle of its segment", () => {
    const stacked = { stackId: "s" };
    expect(values({ series: [series(0, "p", stacked), series(1, "q", stacked)] })).toEqual([
      ["0:0", 100, 254],
      ["1:0", 100, 153.5],
    ]);
  });

  test("a negative bar: below its end", () => {
    const rows = [{ __x: "a", neg: -10 }];
    const axes = { primary: { min: -100 }, secondary: {} };
    const tall: LayoutFrame = { ...frame, plot: { ...PLOT, height: 380 } };
    expect(values({ series: [series(0, "neg")], rows, axes }, tall)).toEqual([["0:0", 100, 322]]);
  });

  test("a point cut off by the axis max has no label and takes no room", () => {
    const axes = { primary: { max: 50 }, secondary: {} };
    const cut: LayoutFrame = { ...frame, plot: { ...PLOT, y: 250, height: 50 } };
    expect(values({ series: [series(0, "p", { kind: "line" })], axes }, cut)).toEqual([]);
  });

  test("series come in document order, and a hidden one leaves its room", () => {
    const lines = (hidden: boolean) => [
      series(0, "p", { kind: "line", hidden }),
      series(1, "q", { kind: "line" }),
    ];
    expect(values({ series: lines(false) }).map(([key]) => key)).toEqual(["0:0"]);
    expect(values({ series: lines(true) }).map(([key]) => key)).toEqual(["1:0"]);
  });

  test("no value labels where they are off", () => {
    expect(values({ series: [series(0, "p")], labelled: false })).toEqual([]);
  });
});

describe("chartTexts: annotations and reference lines", () => {
  const note = { x: "a", text: "Note", series: "p", axis: "primary", anchor: "start" } as const;
  const reference = { index: 0, axis: "primary", value: 100, text: "Goal" } as const;
  const narrow: LayoutFrame = { ...frame, x: () => 20 };
  const flipped = (extra: Partial<LayoutInput>) => [...chartTexts(input(extra), narrow).flipped];

  test("a reference line's text goes to the other side when it meets an annotation", () => {
    expect(flipped({ references: [reference] })).toEqual([]);
    expect(
      flipped({ references: [reference], annotations: [{ ...note, y: 75, lift: 0 }] }),
    ).toEqual([0]);
  });

  test("it stays where the other side would leave the chart", () => {
    const top = { ...reference, value: 290 };
    const annotations = [{ ...note, y: 265, lift: 0 }];
    expect(flipped({ references: [top], annotations })).toEqual([]);
  });

  test("it stays where the other side would leave the plot, over the axis text", () => {
    // the plot starts at 40: left of the line at 60 there is no room for the text inside it
    const inset: LayoutFrame = { ...frame, plot: { ...PLOT, x: 40, width: 360 }, x: () => 60 };
    const vertical = { index: 0, axis: "x", value: "a", text: "Goal" } as const;
    const annotations = [
      { x: "a", text: "Note", axis: "primary", anchor: "start", lift: 0 } as const,
    ];
    const at = (from: LayoutFrame) => [
      ...chartTexts(input({ references: [vertical], annotations }), from).flipped,
    ];
    expect(at({ ...inset, x: () => 200 })).toEqual([0]);
    expect(at(inset)).toEqual([]);
  });

  test("a value label under a number badge is left out", () => {
    const annotations = [{ ...note, y: 96, lift: 0 }];
    const s = [series(0, "p")];
    expect(values({ series: s, annotations, numbered: true })).toEqual([]);
    expect(values({ series: s, numbered: true })).toHaveLength(1);
  });
});

describe("pieTexts", () => {
  const slices = (...all: number[]) =>
    all.map((value, i) => ({ key: `k${i}`, value, valueText: `${value}` }));

  test("each value outside its slice; a slice too small for a label has none", () => {
    const placed = pieTexts(slices(99, 1), 216, 216);
    expect([...placed.keys()]).toEqual(["k0"]);
    expect(placed.get("k0")!.anchor).toBe("middle");
  });

  test("the slice drawn first keeps its place among small neighbours", () => {
    const placed = pieTexts(slices(900, 25, 25, 25, 25), 400, 300);
    expect(placed.has("k1")).toBe(true);
    expect(placed.has("k2")).toBe(false);
  });
});

describe("pointTexts: scatter and bubble values", () => {
  // x is a number axis here: the value is the place
  const numbers: LayoutFrame = { ...frame, x: (value) => Number(value) };
  const set = (
    series: number,
    points: [number, number][],
    area?: number,
    rise = 1,
    clipped = false,
  ) => ({
    clipped,
    series,
    axis: "primary" as const,
    rise,
    format: (value: number) => String(value),
    points: points.map(([x, y], rowIndex) => ({ rowIndex, x, y, area })),
  });

  test("above each point by the radius Recharts draws, series then rows", () => {
    // the plain point is 64px², a radius of 4.51px
    const [a, b] = pointTexts([set(0, [[100, 100]]), set(1, [[200, 100]])], numbers, 400);
    expect([a!.key, b!.key]).toEqual(["0:0", "1:0"]);
    expect(a!.y).toBeCloseTo(200 - Math.sqrt(64 / Math.PI) - 4, 9);
  });

  test("a bubble: its own area and how far its shape reaches", () => {
    const [label] = pointTexts([set(0, [[100, 100]], Math.PI * 100, 1.5)], numbers, 400);
    expect(label!.y).toBeCloseTo(200 - 15 - 4, 9);
  });

  test("kept between the sides of the plot and inside the top of the chart", () => {
    const [label] = pointTexts([set(0, [[0, 10_000]])], numbers, 400);
    expect(label!.x).toBeGreaterThan(0);
    expect(label!.y).toBe(11);
  });

  // the plot reaches from y = 20 (the value 280) to 300; a plain point has a radius of 4.51px
  const written = (points: [number, number][], area?: number, clipped = true) =>
    pointTexts([set(0, points, area, 1, clipped)], numbers, 400).map((label) => label.key);

  test("no value for a point an axis min or max clips away, as Recharts writes none", () => {
    expect(written([[100, 400]])).toEqual([]);
    expect(written([[100, -100]])).toEqual([]);
    // only an axis with a min or a max clips
    expect(written([[100, 400]], undefined, false)).toEqual(["0:0"]);
  });

  test("a point centred on the edge is inside; one that only touches it from outside is not", () => {
    expect(written([[100, 280]])).toEqual(["0:0"]);
    expect(written([[100, 280 + Math.sqrt(64 / Math.PI)]])).toEqual([]);
  });

  test("a bubble centred outside that reaches into the plot keeps its value", () => {
    expect(written([[100, 300]], Math.PI * 900)).toEqual(["0:0"]);
  });

  test("of two close points the first keeps its value", () => {
    const close = set(0, [
      [100, 100],
      [101, 101],
    ]);
    const own = () => ({ values: pointTexts([close], numbers, 400) });
    expect([...chartTexts(input({ rows: [], own }), numbers).values.keys()]).toEqual(["0:0"]);
  });
});

describe("stepTexts: the numbers of a waterfall", () => {
  const bar = (at: string, base: number, delta: number, cumulativeText?: string) => ({
    at,
    base,
    delta,
    kind: "increase" as "increase" | undefined,
    valueText: String(delta),
    cumulativeText,
  });
  const bars = [bar("a", 0, 100, "100"), bar("b", 100, 50)];
  const note = (x: string, y: number) => ({
    x,
    y,
    series: "s",
    text: "n",
    axis: "primary" as const,
    anchor: "middle" as const,
  });

  test("the increment above the bar, the cumulative value above that", () => {
    const { values } = stepTexts(bars, {}, "primary", [], frame);
    expect(values.map((l) => [l.key, l.x, l.y])).toEqual([
      ["0:value", 100, 196],
      ["0:cumulative", 100, 182],
      ["1:value", 300, 146],
    ]);
  });

  test("an annotation on a bar is lifted over what is written above it", () => {
    const notes = [note("b", 150), note("none", 1)];
    const { annotations } = stepTexts(bars, {}, "primary", notes, frame);
    expect(annotations.map((a) => [a.x, a.y, a.lift])).toEqual([["b", 150, 20]]);
  });

  test("nothing for a row without a bar, not even its cumulative value", () => {
    const gap = { ...bar("b", 0, 0, "100"), kind: undefined, valueText: undefined };
    const { values, annotations } = stepTexts(
      [bar("a", 0, 100), gap],
      {},
      "primary",
      [note("b", 1)],
      frame,
    );
    expect(values.map((l) => l.key)).toEqual(["0:value"]);
    expect(annotations.map((a) => a.lift)).toEqual([0]);
  });

  test("a repeated category: an annotation stands where the numbers of its bar do", () => {
    // categories are then placed by row
    const byRow: LayoutFrame = {
      ...frame,
      x: (value, position) =>
        typeof value === "number"
          ? value * 100 + { start: 0, middle: 50, end: 100 }[position]
          : NaN,
    };
    for (const [first, second] of [
      ["b", "c"],
      [2024, 2025],
    ]) {
      const repeated = [first, second, first].map((at) => ({ ...bar("a", 0, 100), at: at! }));
      const notes = [{ ...note("b", 100), x: second! }];
      const { annotations } = stepTexts(repeated, {}, "primary", notes, byRow);
      expect(annotations.map((a) => a.x)).toEqual([1]);
    }
  });
});
