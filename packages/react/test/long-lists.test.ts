// Lists longer than what a call takes as arguments (some 120,000): a host may raise the row limits past that.
import { describe, expect, test } from "bun:test";
import { extentOf } from "../src/extent.ts";
import { sparklinePath } from "../src/blocks/kpi-grid/logic.ts";
import { seriesFormats } from "../src/blocks/chart/plan.ts";
import { funnelDrawing } from "../src/blocks/chart/adapters/funnel.tsx";
import type { ChartAdapterProps } from "../src/blocks/chart/adapter.ts";
import { leadWidthPx, wrapWidthsPx } from "../src/blocks/table/fit-columns.ts";
import { barPath, linePath } from "../src/blocks/table/sparkline/scale.ts";

const LONG = Array.from({ length: 1_000_000 }, (_, i) => i % 1000);

describe("extentOf", () => {
  test("is what Math.min and Math.max give", () => {
    for (const values of [[], [3], [2, -1, 5], [0, -0], [1, Number.NaN, 2]])
      expect(extentOf(values)).toEqual({ min: Math.min(...values), max: Math.max(...values) });
  });

  test("of a list of any length", () => {
    expect(extentOf(LONG)).toEqual({ min: 0, max: 999 });
  });
});

// The size is the point, not the speed: a slow machine may take longer than the default 5 s.
test("the small lines of a table and of a KPI take a list of any length", () => {
  expect(linePath(LONG).dot).not.toBeNull();
  expect(barPath(LONG)).toStartWith("M");
  expect(sparklinePath(LONG)).toStartWith("M");
}, 60_000);

test("a funnel takes a list of stages of any length", () => {
  const field = (key: string) => ({ key, label: key, format: String });
  const props = {
    rows: Array.from({ length: 1_000_000 }, (_, i) => ({ name: `s${i}`, value: i })),
    x: field("name"),
    series: [{ ...field("value"), color: "red", style: {} }],
    extra: {},
    width: 600,
    themeColors: {},
  } as unknown as ChartAdapterProps;
  expect(funnelDrawing(props).groups).toBe(1);
});

test("the column widths of a printed table take texts of any number and length", () => {
  const names = Array.from({ length: 1_000_000 }, () => "a");
  expect(leadWidthPx(names)).toBe(leadWidthPx(["a"]));
  expect(leadWidthPx([])).toBe(0);
  const widthOf = (text: string) =>
    wrapWidthsPx(
      [{ key: "d", type: "date" }] as unknown as Parameters<typeof wrapWidthsPx>[0],
      [{ d: text }] as unknown as Parameters<typeof wrapWidthsPx>[1],
      [],
      { cell: String } as unknown as Parameters<typeof wrapWidthsPx>[3],
    );
  expect(widthOf(names.join(" "))).toEqual(widthOf("a"));
});

test("the format of a series: its own, else its column's; of two with one name the first", () => {
  const formatOf = seriesFormats(
    {
      series: [
        { field: "a", format: { style: "percent" } },
        { field: "a", format: { style: "decimal" } },
        { field: "b" },
        { field: "b", format: { style: "percent" } },
      ],
    } as unknown as Parameters<typeof seriesFormats>[0],
    [
      { key: "a", type: "number", format: { style: "decimal" } },
      { key: "b", type: "number", format: { style: "decimal", maximumFractionDigits: 1 } },
      { key: "b", type: "number", format: { style: "decimal", maximumFractionDigits: 2 } },
      { key: "c", type: "number" },
    ] as unknown as Parameters<typeof seriesFormats>[1],
  );
  expect(formatOf("a")).toEqual({ style: "percent" } as never);
  // as before: the first series of that field decides, and it has none of its own
  expect(formatOf("b")).toEqual({ style: "decimal", maximumFractionDigits: 1 } as never);
  expect(formatOf("c")).toBeUndefined();
  expect(formatOf("d")).toBeUndefined();
});
