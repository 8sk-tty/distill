/** The v0.2 internal contracts stage 1 builds on. */
import { describe, expect, test } from "bun:test";
import { isDatasetFiltered, resolveDatasetFilters } from "../src/data/filtered.ts";
import {
  ATTR,
  filtersKey,
  type CollectRows,
  type SectionContext,
} from "../src/internal/contracts.ts";
import type { ResolvedFilter } from "../src/types.ts";

const filter = (over: Partial<ResolvedFilter> = {}): ResolvedFilter => ({
  id: "period",
  type: "date_range",
  conditions: [{ field: "day", op: "range", value: { gte: "2026-01-01", lt: "2026-02-01" } }],
  ...over,
});

describe("filtersKey (part of the page cache key)", () => {
  test("no filters is the empty string", () => {
    expect(filtersKey([])).toBe("");
  });
  test("equal by content, whatever the object key order", () => {
    const reordered: ResolvedFilter = {
      conditions: [{ value: { lt: "2026-02-01", gte: "2026-01-01" }, op: "range", field: "day" }],
      type: "date_range",
      id: "period",
    };
    expect(filtersKey([reordered])).toBe(filtersKey([filter()]));
  });
  test("the order of `in` values does not matter, and the input is not reordered", () => {
    const keyOf = (value: (string | number)[]) =>
      filtersKey([filter({ conditions: [{ field: "day", op: "in", value }] })]);
    const values = ["b", "a"];
    expect(keyOf(values)).toBe(keyOf(["a", "b"]));
    expect(values).toEqual(["b", "a"]);
    expect(keyOf([1, "1"])).toBe(keyOf(["1", 1]));
    expect(keyOf([1])).not.toBe(keyOf(["1"]));
  });
  test("changes with the id, field, op and value", () => {
    const base = filtersKey([filter()]);
    const others: ResolvedFilter[] = [
      filter({ id: "other" }),
      filter({ conditions: [{ field: "day2", op: "range", value: { gte: "2026-01-01" } }] }),
      filter({ conditions: [{ field: "day", op: "range", value: { gte: "2026-01-01" } }] }),
      filter({ conditions: [{ field: "day", op: "range", value: { lt: "2026-01-01" } }] }),
      filter({ conditions: [{ field: "day", op: "eq", value: "1" }] }),
      filter({ conditions: [{ field: "day", op: "eq", value: 1 }] }),
      filter({ conditions: [{ field: "day", op: "in", value: ["1"] }] }),
      filter({ conditions: [{ field: "day", op: "contains", value: "1" }] }),
    ];
    const keys = [base, ...others.map((f) => filtersKey([f]))];
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("print CSS attributes", () => {
  test("names", () => {
    expect(ATTR.break).toBe("data-ds-break");
    expect(ATTR.sectionLevel).toBe("data-ds-section-level");
    expect(ATTR.candidateHeading).toBe("data-ds-candidate-heading");
  });
});

describe("types stage 1 implements", () => {
  test("SectionContext", () => {
    const section: SectionContext = { numberPath: [1, 2], depth: 1 };
    expect(section.numberPath.join(".")).toBe("1.2");
  });
  test("CollectRows can be called with only a cap", async () => {
    const collect: CollectRows = async (_datasetId, { cap }) => ({
      rows: [],
      total: cap + 1,
      truncated: true,
    });
    expect(await collect("orders", { cap: 10_000 })).toEqual({
      rows: [],
      total: 10_001,
      truncated: true,
    });
  });
});

describe("data/filtered.ts: a document without filters", () => {
  const source = {
    document: { datasets: {}, filters: [] },
    state: { switch: {}, sort: {}, filters: { q: "x" } },
  } as unknown as Parameters<typeof isDatasetFiltered>[1];

  test("nothing is filtered, whatever the state holds", () => {
    expect(isDatasetFiltered("orders", source)).toBe(false);
    expect(resolveDatasetFilters("orders", source)).toEqual([]);
  });
});
