// The size limits themselves (m9.md 3.1, 3.7): which values a host may set, and the row cut that the
// parser and the renderer (url datasets) share. What the parser does past each limit is tested with
// the documents of fixtures/limits.
import { describe, expect, test } from "bun:test";
import { DEFAULT_LIMITS, type DistillLimits } from "../src/index.ts";
import { cutRows, invalidLimits, isLongerThan, repeatMax, resolveLimits } from "../src/internal.ts";

describe("resolveLimits", () => {
  test("nothing written gives the defaults", () => {
    expect(resolveLimits(undefined)).toEqual({ ...DEFAULT_LIMITS });
    expect(resolveLimits({ maxBlocks: undefined } as never)).toEqual({ ...DEFAULT_LIMITS });
    expect(resolveLimits(null as never)).toEqual({ ...DEFAULT_LIMITS });
  });

  test("a limit can be lowered and raised", () => {
    const limits = { maxBlocks: 10, maxRowsPerDataset: 1_000_000 };
    expect(resolveLimits(limits)).toEqual({ ...DEFAULT_LIMITS, ...limits });
    expect(invalidLimits(limits)).toEqual([]);
  });

  test.each([
    ["zero", { maxBlocks: 0 }],
    ["negative", { maxFilters: -1 }],
    ["a fraction", { maxCharts: 1.5 }],
    ["NaN", { maxStringLength: Number.NaN }],
    ["Infinity", { maxRowsPerDataset: Number.POSITIVE_INFINITY }],
    ["a string", { maxBlocks: "10" }],
    ["null", { maxBlocks: null }],
    ["maxDepth over 32", { maxDepth: 33 }],
    ["maxRepeatInstances over 100", { maxRepeatInstances: 101 }],
    ["maxClaimsPerInsight over 50", { maxClaimsPerInsight: 51 }],
  ])("%s is ignored and named", (_, limits) => {
    expect(resolveLimits(limits as Partial<DistillLimits>)).toEqual({ ...DEFAULT_LIMITS });
    expect(invalidLimits(limits as Partial<DistillLimits>)).toEqual(Object.keys(limits) as never);
  });

  test("the defaults cannot be changed", () => {
    expect(Object.isFrozen(DEFAULT_LIMITS)).toBe(true);
  });
});

test("isLongerThan counts code points", () => {
  expect(isLongerThan("abc", 3)).toBe(false);
  expect(isLongerThan("abcd", 3)).toBe(true);
  expect(isLongerThan("😀😀😀", 3)).toBe(false);
  expect(isLongerThan("😀😀😀a", 3)).toBe(true);
});

test("repeatMax is the smaller of max (24 when not written) and the limit", () => {
  expect(repeatMax(undefined, resolveLimits(undefined))).toBe(24);
  expect(repeatMax(undefined, resolveLimits({ maxRepeatInstances: 10 }))).toBe(10);
  expect(repeatMax(5, resolveLimits({ maxRepeatInstances: 10 }))).toBe(5);
});

describe("cutRows", () => {
  const limits = { maxRowsPerDataset: 3, maxCellsPerDataset: 100, maxStringLength: 4 };
  const rowsOf = (n: number) => Array.from({ length: n }, (_, i) => ({ a: i, b: "x" }));

  test("rows within the limits are returned as they are", () => {
    const rows = rowsOf(3);
    const cut = cutRows(rows, ["a", "b"], limits);
    expect(cut.rows).toBe(rows);
    expect(cut).toMatchObject({ omitted: 0, blanked: 0, blankedCells: [] });
  });

  test("the first rows are kept", () => {
    const rows = rowsOf(5);
    const cut = cutRows(rows, ["a", "b"], limits);
    expect(cut.rows).toEqual(rows.slice(0, 3));
    expect(cut.omitted).toBe(2);
    expect(rows).toHaveLength(5);
  });

  test("the cell limit cuts whole rows", () => {
    const cut = cutRows(rowsOf(3), ["a", "b"], { ...limits, maxCellsPerDataset: 5 });
    expect(cut.rows).toHaveLength(2);
    expect(cut.omitted).toBe(1);
  });

  test("over-long text becomes null in a copy of its row", () => {
    const rows = [{ a: "1234" }, { a: "12345", b: "12345" }];
    const cut = cutRows(rows, ["a"], limits);
    // `b` is not a column in use, so it is not looked at.
    expect(cut.rows).toEqual([{ a: "1234" }, { a: null, b: "12345" }]);
    expect(cut).toMatchObject({ omitted: 0, blanked: 1, blankedCells: [{ row: 1, key: "a" }] });
    expect(cut.rows[0]).toBe(rows[0]);
    expect(rows[1]!.a).toBe("12345");
  });

  test("a column called __proto__ is blanked without touching the prototype", () => {
    const row = JSON.parse('{"__proto__":"12345"}') as object;
    const [cut] = cutRows([row], ["__proto__"], limits).rows as [object];
    expect(Object.getPrototypeOf(cut)).toBe(Object.prototype);
    expect(Object.getOwnPropertyDescriptor(cut, "__proto__")?.value).toBeNull();
  });

  test("at most 100 cells are named, all are counted", () => {
    const rows = Array.from({ length: 150 }, () => ({ a: "12345" }));
    const cut = cutRows(rows, ["a"], {
      ...limits,
      maxRowsPerDataset: 1000,
      maxCellsPerDataset: 1000,
    });
    expect(cut.blanked).toBe(150);
    expect(cut.blankedCells).toHaveLength(100);
  });

  test("entries that are not rows are left for the validation", () => {
    const rows = [null, "12345", ["12345"]];
    expect(cutRows(rows, ["0"], limits).rows).toBe(rows);
  });
});
