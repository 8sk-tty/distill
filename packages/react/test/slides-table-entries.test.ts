import { describe, expect, test } from "bun:test";
import { slideTableEntries, slideTableFacts } from "../src/slides/table-entries.ts";
import type { Column } from "../src/types.ts";

const columns: Column[] = [
  { key: "g", label: "Group", type: "string" },
  { key: "n", label: "N", type: "number" },
];
const rows = [
  { g: "a", n: 1 },
  { g: "a", n: 2 },
  { g: "b", n: 3 },
];

describe("slideTableEntries", () => {
  test("one entry per row without groupBy", () => {
    const entries = slideTableEntries({ rows, columns, groupBy: undefined, showSubtotals: false });
    expect(entries.map((e) => e.kind)).toEqual(["data", "data", "data"]);
  });

  test("group headings count as entries", () => {
    const entries = slideTableEntries({
      rows,
      columns,
      groupBy: { field: "g" },
      showSubtotals: false,
    });
    expect(entries.map((e) => e.kind)).toEqual(["heading", "data", "data", "heading", "data"]);
  });
});

describe("slideTableFacts", () => {
  test("rows are the entry count; omitted and filtered pass through", () => {
    const entries = slideTableEntries({
      rows,
      columns,
      groupBy: { field: "g" },
      showSubtotals: false,
    });
    const data = { omitted: 4, complete: true };
    expect(slideTableFacts(entries, data, true)).toEqual({
      rows: 5,
      omitted: 4,
      filtered: true,
      headings: [0, 3],
    });
  });
});
