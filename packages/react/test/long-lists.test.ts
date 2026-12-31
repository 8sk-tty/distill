// Lists longer than what a call takes as arguments (some 120,000): a host may raise the row limits past that.
import { describe, expect, test } from "bun:test";
import { extentOf } from "../src/extent.ts";
import { sparklinePath } from "../src/blocks/kpi-grid/logic.ts";
import { seriesFormats } from "../src/blocks/chart/plan.ts";
import { linePath } from "../src/blocks/table/sparkline/scale.ts";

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

test("the small lines of a table and of a KPI take a list of any length", () => {
  expect(linePath(LONG).dot).not.toBeNull();
  expect(sparklinePath(LONG)).toStartWith("M");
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
