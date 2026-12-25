import { describe, expect, test } from "bun:test";
import {
  chartTexts,
  pieTexts,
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
