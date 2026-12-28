// The display-row model of the table (m3.md 3.11): which rows are drawn, in which order, once group headings and an
// open row detail are counted. Pure: no React.
import { describe, expect, test } from "bun:test";
import {
  buildInlineEntries,
  groupCellBlank,
  inlineList,
  keepOpenDetail,
  refList,
  sameGroup,
  type DisplayEntry,
  type GroupBySpec,
} from "../src/blocks/table/display-rows.ts";
import type { Column, Row, RowState } from "../src/types.ts";
import { columns, ledger } from "./table-harness.tsx";

const kinds = (entries: readonly DisplayEntry[]) =>
  entries.map((e) =>
    e.kind === "heading"
      ? `h:${String(e.group)}`
      : `${e.kind === "data" ? "r" : "d"}${e.dataIndex}`,
  );

describe("sameGroup (the same keys as the sort and the matcher)", () => {
  test("equal values, and a missing value is the same group as null", () => {
    expect(sameGroup("string", "east", "east")).toBe(true);
    expect(sameGroup("string", "east", "west")).toBe(false);
    expect(sameGroup("string", undefined, null)).toBe(true);
    expect(sameGroup("string", null, "")).toBe(false);
    expect(sameGroup("number", 1, 1)).toBe(true);
    expect(sameGroup("string", 1, "1")).toBe(false);
  });

  test("a datetime is its instant: two spellings of one instant are one group", () => {
    expect(sameGroup("datetime", "2024-01-01T09:00:00+09:00", "2024-01-01T00:00:00Z")).toBe(true);
    expect(sameGroup("datetime", "2024-01-01T09:00:00Z", "2024-01-01T00:00:00Z")).toBe(false);
  });

  test("a cell that does not fit the column type is missing, like null", () => {
    expect(sameGroup("number", "", null)).toBe(true);
    expect(sameGroup("number", "", undefined)).toBe(true);
    expect(sameGroup("number", "", 0)).toBe(false);
    expect(sameGroup("datetime", "not a date", null)).toBe(true);
    expect(sameGroup("boolean", "true", true)).toBe(false);
    expect(sameGroup("boolean", "true", null)).toBe(true);
    expect(sameGroup("boolean", true, true)).toBe(true);
    expect(sameGroup("boolean", true, false)).toBe(false);
  });
});

describe("buildInlineEntries: heading rows", () => {
  const input = { rows: ledger, columns, showSubtotals: true, openDetail: null } as const;

  test("without groupBy: one data entry per row", () => {
    const { entries } = buildInlineEntries({ ...input });
    expect(kinds(entries)).toEqual(["r0", "r1", "r2", "r3", "r4", "r5"]);
  });

  test("a heading precedes each run of the same group value", () => {
    const { entries } = buildInlineEntries({ ...input, groupBy: { field: "region" } });
    expect(kinds(entries)).toEqual([
      "h:east",
      "r0",
      "r1",
      "h:north",
      "r2",
      "h:south",
      "r3",
      "h:west",
      "r4",
      "r5",
    ]);
  });

  test("a group that comes back (rows not sorted by it) gets its own heading again", () => {
    const rows: Row[] = [{ region: "a" }, { region: "b" }, { region: "a" }];
    const { entries } = buildInlineEntries({ ...input, rows, groupBy: { field: "region" } });
    expect(kinds(entries)).toEqual(["h:a", "r0", "h:b", "r1", "h:a", "r2"]);
  });

  test("a missing value and null are one group", () => {
    const rows: Row[] = [{ region: null }, {}, { region: "a" }];
    const { entries } = buildInlineEntries({ ...input, rows, groupBy: { field: "region" } });
    expect(kinds(entries)).toEqual(["h:null", "r0", "r1", "h:a", "r2"]);
  });

  test("rows the sort sees as one group stay one heading: one instant in two spellings, a blank number cell and null", () => {
    const stamps: Column[] = [
      { key: "at", label: "At", type: "datetime" },
      { key: "n", label: "N", type: "number" },
    ];
    const at = (rows: Row[], field: string) =>
      kinds(
        buildInlineEntries({
          rows,
          columns: stamps,
          showSubtotals: true,
          openDetail: null,
          groupBy: { field },
        }).entries,
      );
    expect(
      at(
        [
          { at: "2024-01-01T09:00:00+09:00" },
          { at: "2024-01-01T00:00:00Z" },
          { at: "2024-01-01T09:00:00+09:00" },
        ],
        "at",
      ).filter((k) => k.startsWith("h:")),
    ).toHaveLength(1);
    expect(
      at([{ n: null }, { n: "" }, {}, { n: 1 }], "n").filter((k) => k.startsWith("h:")),
    ).toEqual(["h:null", "h:1"]);
  });

  test("a subtotal still lands on a group whose rows are spelt differently", () => {
    const stamps: Column[] = [{ key: "at", label: "At", type: "datetime" }];
    const { entries, unmatched } = buildInlineEntries({
      rows: [{ at: "2024-01-01T09:00:00+09:00" }, { at: "2024-01-01T00:00:00Z" }],
      columns: stamps,
      showSubtotals: true,
      openDetail: null,
      groupBy: {
        field: "at",
        subtotals: [{ group: "2024-01-01T00:00:00Z", values: { n: 1 } }],
      },
    });
    expect(entries.filter((e) => e.kind === "heading")).toHaveLength(1);
    expect(unmatched).toEqual([]);
  });

  test("heading keys are stable: they follow the first row of the group", () => {
    const { entries } = buildInlineEntries({ ...input, groupBy: { field: "region" } });
    expect(entries.filter((e) => e.kind === "heading").map((e) => e.key)).toEqual([
      "h:0",
      "h:2",
      "h:3",
      "h:4",
    ]);
  });

  test("no rows: no entries", () => {
    expect(
      buildInlineEntries({ ...input, rows: [], groupBy: { field: "region" } }).entries,
    ).toEqual([]);
  });
});

describe("buildInlineEntries: subtotals", () => {
  const groupBy: GroupBySpec = {
    field: "region",
    subtotals: [
      { group: "east", values: { sales: 2000, cost: 700 } },
      { group: "west", values: { sales: 1350 } },
      { group: "mars", values: { sales: 1 } },
    ],
  };
  const input = { rows: ledger, columns, groupBy, openDetail: null } as const;

  test("a heading carries the subtotal written for its group; others carry none", () => {
    const { entries } = buildInlineEntries({ ...input, showSubtotals: true });
    const headings = entries.filter((e) => e.kind === "heading");
    expect(headings.map((h) => [h.group, h.subtotal?.values])).toEqual([
      ["east", { sales: 2000, cost: 700 }],
      ["north", undefined],
      ["south", undefined],
      ["west", { sales: 1350 }],
    ]);
  });

  test("a subtotal whose group has no row is reported, once", () => {
    const { unmatched } = buildInlineEntries({ ...input, showSubtotals: true });
    expect(unmatched.map((u) => u.group)).toEqual(["mars"]);
    // the position in groupBy.subtotals, which is what a diagnostic path needs
    expect(input.groupBy.subtotals?.[unmatched[0]!.index]?.group).toBe("mars");
  });

  test("hidden (a filter is on): no subtotal on any heading, and nothing is reported", () => {
    const { entries, unmatched } = buildInlineEntries({ ...input, showSubtotals: false });
    expect(entries.filter((e) => e.kind === "heading").every((h) => h.subtotal === undefined)).toBe(
      true,
    );
    expect(unmatched).toEqual([]);
  });

  test("the group is matched with the column's own comparison (a number column)", () => {
    const numeric: Column[] = [{ key: "year", label: "Year", type: "number" }];
    const rows: Row[] = [{ year: 2025 }, { year: 2026 }];
    const { entries } = buildInlineEntries({
      rows,
      columns: numeric,
      groupBy: { field: "year", subtotals: [{ group: 2026, values: { year: 1 } }] },
      showSubtotals: true,
      openDetail: null,
    });
    expect(
      entries.filter((e) => e.kind === "heading").map((h) => h.subtotal !== undefined),
    ).toEqual([false, true]);
  });

  test("a null group matches rows whose value is missing", () => {
    const { entries } = buildInlineEntries({
      rows: [{ region: null }, {}, { region: "a" }],
      columns,
      groupBy: { field: "region", subtotals: [{ group: null, values: { sales: 5 } }] },
      showSubtotals: true,
      openDetail: null,
    });
    expect(
      entries.filter((e) => e.kind === "heading").map((h) => h.subtotal !== undefined),
    ).toEqual([true, false]);
  });
});

describe("buildInlineEntries: the open row detail", () => {
  test("the detail entry follows its data row", () => {
    const { entries } = buildInlineEntries({
      rows: ledger,
      columns,
      groupBy: { field: "region" },
      showSubtotals: true,
      openDetail: 1,
    });
    expect(kinds(entries)).toEqual([
      "h:east",
      "r0",
      "r1",
      "d1",
      "h:north",
      "r2",
      "h:south",
      "r3",
      "h:west",
      "r4",
      "r5",
    ]);
  });

  test("an index that is not a row adds nothing", () => {
    const { entries } = buildInlineEntries({
      rows: ledger,
      columns,
      showSubtotals: true,
      openDetail: 99,
    });
    expect(entries).toHaveLength(ledger.length);
  });
});

describe("the entry lists", () => {
  test("an inline list: count, at, and the data row each entry stands for", () => {
    const { entries } = buildInlineEntries({
      rows: ledger,
      columns,
      groupBy: { field: "region" },
      showSubtotals: true,
      openDetail: null,
    });
    const list = inlineList(entries);
    expect(list.count).toBe(10);
    expect(list.at(0).kind).toBe("heading");
    expect(list.dataIndexAt(0)).toBe(0); // a heading asks for the row under it
    expect(list.dataIndexAt(4)).toBe(2);
  });

  test("a ref list without a detail is one data entry per row", () => {
    const list = refList(100_000, null);
    expect(list.count).toBe(100_000);
    expect(list.at(7)).toEqual({ kind: "data", dataIndex: 7 });
    expect(list.dataIndexAt(7)).toBe(7);
  });

  test("a ref list with a detail open at 3 has one entry more, right after row 3", () => {
    const list = refList(10, 3);
    expect(list.count).toBe(11);
    expect(list.at(3)).toEqual({ kind: "data", dataIndex: 3 });
    expect(list.at(4)).toEqual({ kind: "detail", dataIndex: 3 });
    expect(list.at(5)).toEqual({ kind: "data", dataIndex: 4 });
    expect(list.dataIndexAt(4)).toBe(3);
    expect(list.dataIndexAt(10)).toBe(9);
  });

  test("a ref list ignores a detail outside its rows", () => {
    expect(refList(10, 10).count).toBe(10);
    expect(refList(10, -1).count).toBe(10);
  });
});

describe("groupCellBlank (ref: the group value shows on the first row of a group only)", () => {
  const loaded = (row: Row): RowState => ({ state: "loaded", row });
  const rows: Row[] = [{ g: "a" }, { g: "a" }, { g: "b" }];
  const getRow = (i: number): RowState => (rows[i] ? loaded(rows[i]) : { state: "pending" });

  test("row 0 always shows it", () => {
    expect(groupCellBlank("g", "string", 0, getRow)).toBe(false);
  });
  test("a row that repeats the previous row's group is blank; a new group shows it", () => {
    expect(groupCellBlank("g", "string", 1, getRow)).toBe(true);
    expect(groupCellBlank("g", "string", 2, getRow)).toBe(false);
  });
  test("an unloaded previous row: show the value (never hide what cannot be compared)", () => {
    expect(groupCellBlank("g", "string", 5, getRow)).toBe(false);
    expect(groupCellBlank("g", "string", 1, () => ({ state: "failed", error: null }))).toBe(false);
  });
  test("a row that is not loaded has nothing to blank", () => {
    expect(
      groupCellBlank("g", "string", 4, (i) =>
        i === 3 ? loaded({ g: "a" }) : { state: "pending" },
      ),
    ).toBe(false);
  });
});

describe("keepOpenDetail", () => {
  const loaded = (row: Row): RowState => ({ state: "loaded", row });
  const getRow = (i: number): RowState => (i < 5 ? loaded({ i }) : { state: "pending" });

  test("nothing open stays closed", () => {
    expect(keepOpenDetail(null, "k", 5, getRow)).toBeNull();
  });
  test("stays open while its key, its row and its loaded state hold", () => {
    expect(keepOpenDetail({ index: 2, key: "k" }, "k", 5, getRow)).toBe(2);
  });
  test("closes when the key changed (sort, status)", () => {
    expect(keepOpenDetail({ index: 2, key: "k" }, "other", 5, getRow)).toBeNull();
  });
  test("inline: closes when the rows are another array (a filter), stays on the same one", () => {
    const rows: Row[] = [{ i: 0 }, { i: 1 }, { i: 2 }];
    expect(keepOpenDetail({ index: 1, key: "k", rows }, "k", 3, getRow, rows)).toBe(1);
    expect(keepOpenDetail({ index: 1, key: "k", rows }, "k", 3, getRow, [...rows])).toBeNull();
    expect(keepOpenDetail({ index: 1, key: "k", rows }, "k", 3, getRow, undefined)).toBeNull();
  });
  test("closes when the row is gone (total shrank) or is no longer loaded", () => {
    expect(keepOpenDetail({ index: 7, key: "k" }, "k", 5, getRow)).toBeNull();
    expect(keepOpenDetail({ index: 2, key: "k" }, "k", 5, () => ({ state: "pending" }))).toBeNull();
    expect(
      keepOpenDetail({ index: 2, key: "k" }, "k", 5, () => ({ state: "failed", error: null })),
    ).toBeNull();
  });
});

describe("subtotals of many groups", () => {
  const subtotalsOf = (rows: Row[], type: Column["type"], groups: GroupBySpec["subtotals"]) =>
    buildInlineEntries({
      rows,
      columns: [{ key: "g", type }],
      groupBy: { field: "g", subtotals: groups },
      showSubtotals: true,
      openDetail: null,
    });
  const headings = (entries: readonly DisplayEntry[]) =>
    entries.flatMap((e) => (e.kind === "heading" ? [e.subtotal?.values.n] : []));

  test("repeated subtotals of one group are taken in their order", () => {
    const { entries, unmatched } = subtotalsOf(
      [{ g: "a" }, { g: "b" }, { g: "a" }, { g: null }, {}],
      "string",
      [
        { group: "a", values: { n: 1 } },
        { group: null, values: { n: 2 } },
        { group: "a", values: { n: 3 } },
        { group: "a", values: { n: 4 } },
      ],
    );
    expect(headings(entries)).toEqual([1, undefined, 3, 2]);
    expect(unmatched).toEqual([{ index: 3, group: "a" }]);
  });

  test("a boolean group may be written as text; a value of another type matches nothing", () => {
    const booleans = subtotalsOf([{ g: true }, { g: false }], "boolean", [
      { group: "false", values: { n: 1 } },
      { group: "true", values: { n: 2 } },
      { group: 1, values: { n: 3 } },
    ]);
    expect(headings(booleans.entries)).toEqual([2, 1]);
    const numbers = subtotalsOf([{ g: "x" }], "number", [{ group: "x", values: { n: 1 } }]);
    expect(headings(numbers.entries)).toEqual([undefined]);
    expect(numbers.unmatched).toHaveLength(1);
  });

  test("the work grows with the number of groups, not with its square", () => {
    const rows = Array.from({ length: 30_000 }, (_, i) => ({ g: i }));
    const groups = rows.map((row) => ({ group: row.g, values: { n: row.g } }));
    const start = performance.now();
    const { unmatched } = subtotalsOf(rows, "number", groups);
    expect(performance.now() - start).toBeLessThan(1000);
    expect(unmatched).toEqual([]);
  });
});
