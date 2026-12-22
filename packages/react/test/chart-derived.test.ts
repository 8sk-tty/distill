// The pure chart geometry every adapter shares (m4.md 3.9): waterfall bar positions and the scatter bubble radius.
import { describe, expect, test } from "bun:test";
import { bubbleRadius, waterfallSteps } from "../src/blocks/chart/derived.ts";

describe("waterfallSteps", () => {
  test("increments stack on the running total; a total row goes from 0 to its own value", () => {
    expect(waterfallSteps([100, 30, -20, 90], [true, false, false, true])).toEqual([
      { start: 0, end: 100, kind: "total" },
      { start: 100, end: 130, kind: "increase" },
      { start: 130, end: 110, kind: "decrease" },
      { start: 0, end: 90, kind: "total" },
    ]);
  });

  test("the running total continues from a total row's value, not from the sum before it", () => {
    expect(waterfallSteps([10, 50, 5], [false, true, false])[2]).toEqual({
      start: 50,
      end: 55,
      kind: "increase",
    });
  });

  test("steps cross zero and negative totals stay below it", () => {
    expect(waterfallSteps([20, -50, -30], [false, false, true])).toEqual([
      { start: 0, end: 20, kind: "increase" },
      { start: 20, end: -30, kind: "decrease" },
      { start: 0, end: -30, kind: "total" },
    ]);
  });

  test("a row without a number has no bar and leaves the running total alone", () => {
    expect(waterfallSteps([10, null, Number.NaN, 5], [false, true, false, false])).toEqual([
      { start: 0, end: 10, kind: "increase" },
      undefined,
      undefined,
      { start: 10, end: 15, kind: "increase" },
    ]);
  });

  test("without totalFlag every row is an increment; 0 counts as an increase", () => {
    expect(waterfallSteps([0, -1])).toEqual([
      { start: 0, end: 0, kind: "increase" },
      { start: 0, end: -1, kind: "decrease" },
    ]);
  });
});

describe("bubbleRadius", () => {
  test("4 px at the smallest, 16 px at the largest, by the ratio of square roots", () => {
    expect(bubbleRadius(4, 4, 100)).toBe(4);
    expect(bubbleRadius(100, 4, 100)).toBe(16);
    // sqrt: 2 .. 10, 6 is half way
    expect(bubbleRadius(36, 4, 100)).toBe(10);
  });

  test("min = max gives the middle radius", () => {
    expect(bubbleRadius(7, 7, 7)).toBe(10);
  });

  test("a size below 0 counts as 0; a row without a number has no radius", () => {
    expect(bubbleRadius(-5, -5, 100)).toBe(4);
    expect(bubbleRadius(null, 0, 100)).toBeUndefined();
    expect(bubbleRadius(Number.NaN, 0, 100)).toBeUndefined();
  });
});
