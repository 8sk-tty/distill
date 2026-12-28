// Inline datasets: the matching rules of ADR 0002 D-5, seen through the store.
import { describe, expect, test } from "bun:test";
import type { Column, Row } from "@8sk-tty/distill-schema";
import { filterRows } from "../src/data/filter-match.ts";
import { resolveDatasetFilters } from "../src/data/filtered.ts";
import type {
  DatasetState,
  FilterState,
  InlineDatasetState,
  PrintDatasetState,
  ResolvedFilter,
} from "../src/types.ts";
import { COLUMNS, filterDocument, nameContains, state } from "./data-filter-helpers.ts";
import { harness, inlineEntry, request } from "./data-helpers.ts";

const ROWS: Row[] = [
  { name: "Apple", note: "red", n: 1, day: "2026-03-07", at: "2026-03-08T07:59:59Z" },
  { name: "banana", note: "Yellow", n: 2.5, day: "2026-03-08", at: "2026-03-08T08:00:00Z" },
  { name: "Cherry", note: "RED", n: 3, day: "2026-03-09", at: "2026-03-09T06:59:59Z" },
  { name: "date", note: null, n: null, day: null, at: "2026-03-09T00:00:00-07:00" },
  { name: "1", n: "1", day: "not a day", at: "2026-03-08T12:00:00" },
];

const inline = (s: DatasetState | undefined) => s as InlineDatasetState;
const names = (rows: readonly Row[]) => rows.map((r) => r.name);

/** state values -> resolveDatasetFilters -> the rows the store shows. */
function shown(filters: unknown[], values: FilterState, timezone?: string, rows = ROWS) {
  const document = filterDocument(filters, { timezone, rows });
  const resolved = resolveDatasetFilters("inl", { document, state: state(values) });
  const h = harness({ datasets: { inl: inlineEntry(rows, COLUMNS) } });
  const consumer = h.store.createConsumer(request({ datasetKey: "inl", filters: resolved }));
  return names(inline(consumer.read()).rows);
}

const f = (id: string, type: string, fields: string[], options?: string[]) => ({
  id,
  type,
  ...(options ? { options } : {}),
  bindings: fields.map((field) => ({ dataset: "inl", field })),
});

describe("matching", () => {
  test("select is equality, case included", () => {
    expect(shown([f("s", "select", ["name"], ["Apple", "apple"])], { s: "Apple" })).toEqual([
      "Apple",
    ]);
    expect(shown([f("s", "select", ["name"], ["Apple", "apple"])], { s: "apple" })).toEqual([]);
  });

  test("a number column compares numbers; a text cell in it does not match", () => {
    expect(shown([f("s", "select", ["n"], ["1", "2.5"])], { s: "1" })).toEqual(["Apple"]);
    expect(shown([f("s", "select", ["n"], ["1.0"])], { s: "1.0" })).toEqual(["Apple"]);
  });

  test("multi_select matches any listed value", () => {
    expect(shown([f("m", "multi_select", ["n"], ["1", "3"])], { m: ["1", "3"] })).toEqual([
      "Apple",
      "Cherry",
    ]);
  });

  test("multi_select on a string column matches any listed value, and only exactly", () => {
    // A substring match would also keep "Apple pie", a case-insensitive one "apple".
    const rows = ["Apple", "Apple pie", "apple", "Cherry", "date"].map((name) => ({ name }));
    const m = [f("m", "multi_select", ["name"], ["Apple", "Cherry", "date"])];
    expect(shown(m, { m: ["Apple", "Cherry"] }, undefined, rows)).toEqual(["Apple", "Cherry"]);
  });

  test("search is a case-insensitive substring of any bound column", () => {
    expect(shown([f("q", "search", ["name", "note"])], { q: "RE" })).toEqual(["Apple", "Cherry"]);
    expect(shown([f("q", "search", ["name", "note"])], { q: "an" })).toEqual(["banana"]);
    expect(shown([f("q", "search", ["name", "note"])], { q: "e " })).toEqual([]);
  });

  test("search does no Unicode normalization", () => {
    const rows = [{ name: "café" }, { name: "café" }];
    const h = harness({ datasets: { t: inlineEntry(rows, COLUMNS) } });
    const consumer = h.store.createConsumer(
      request({ datasetKey: "t", filters: [nameContains("CAFÉ")] }),
    );
    expect(names(inline(consumer.read()).rows)).toEqual(["café"]);
  });

  test("date: both ends included, either end open; missing and malformed cells do not match", () => {
    const d = [f("d", "date_range", ["day"])];
    expect(shown(d, { d: { from: "2026-03-07", to: "2026-03-08" } })).toEqual(["Apple", "banana"]);
    expect(shown(d, { d: { from: "2026-03-08" } })).toEqual(["banana", "Cherry"]);
    expect(shown(d, { d: { to: "2026-03-07" } })).toEqual(["Apple"]);
    expect(shown(d, { d: { to: "9999-12-31" } })).toEqual(["Apple", "banana", "Cherry"]);
  });

  test("datetime: instants against the day bounds of the document's time zone", () => {
    const d = [f("d", "date_range", ["at"])];
    const march8 = { d: { from: "2026-03-08", to: "2026-03-08" } };
    // Los Angeles: [08:00Z on the 8th, 07:00Z on the 9th). The cell without an offset is invalid.
    expect(shown(d, march8, "America/Los_Angeles")).toEqual(["banana", "Cherry"]);
    // UTC: the whole of the 8th.
    expect(shown(d, march8)).toEqual(["Apple", "banana"]);
  });

  test("filters are AND; the bindings of one filter are OR", () => {
    const defs = [f("q", "search", ["name", "note"]), f("n", "select", ["n"], ["1", "3"])];
    expect(shown(defs, { q: "red", n: "3" })).toEqual(["Cherry"]);
    expect(shown(defs, { q: "banana", n: "3" })).toEqual([]);
  });

  test("a condition on a column the row only inherits does not match", () => {
    const filters: ResolvedFilter[] = [
      { id: "x", type: "search", conditions: [{ field: "toString", op: "contains", value: "a" }] },
    ];
    const columns = [...COLUMNS, { key: "toString", type: "string" as const }];
    const h = harness({ datasets: { t: inlineEntry(ROWS, columns) } });
    const consumer = h.store.createConsumer(request({ datasetKey: "t", filters }));
    expect(inline(consumer.read()).rows).toEqual([]);
  });
});

describe("inline store", () => {
  const rows: Row[] = Array.from({ length: 10 }, (_, i) => ({
    name: i % 2 ? "odd" : "even",
    n: i,
  }));
  const setup = () => harness({ datasets: { t: inlineEntry(rows, COLUMNS) } });
  const ns = (list: readonly Row[]) => list.map((r) => r.n);
  const DESC = [{ field: "n", dir: "desc" as const }];

  test("filtered, then sorted; total is the filtered count", () => {
    const s = inline(
      setup()
        .store.createConsumer(
          request({ datasetKey: "t", sort: DESC, filters: [nameContains("odd")] }),
        )
        .read(),
    );
    expect(ns(s.rows)).toEqual([9, 7, 5, 3, 1]);
    expect(s.total).toBe(5);
    expect(s.status).toBe("ready");
  });

  test("print and snapshot read the same filters, and filter before maxRows", () => {
    for (const purpose of ["print", "snapshot"] as const) {
      const s = setup()
        .store.createConsumer(
          request({ datasetKey: "t", purpose, maxRows: 2, filters: [nameContains("odd")] }),
        )
        .read() as PrintDatasetState;
      expect(ns(s.rows)).toEqual([1, 3]);
      expect(s.total).toBe(5);
      expect(s.omitted).toBe(3);
    }
  });

  test("no row left: empty", () => {
    const s = inline(
      setup()
        .store.createConsumer(request({ datasetKey: "t", filters: [nameContains("none")] }))
        .read(),
    );
    expect(s.status).toBe("empty");
    expect(s.total).toBe(0);
  });

  test("consumers with different filters do not share rows; equal filters do", () => {
    const h = setup();
    const read = (filters: ResolvedFilter[]) =>
      inline(h.store.createConsumer(request({ datasetKey: "t", filters })).read()).rows;
    const odd = read([nameContains("odd")]);
    const even = read([nameContains("even")]);
    expect(ns(odd)).toEqual([1, 3, 5, 7, 9]);
    expect(ns(even)).toEqual([0, 2, 4, 6, 8]);
    expect(read([nameContains("odd")])).toBe(odd);
    expect(read([])).toBe(rows);
  });
});

describe("filterRows with many conditions", () => {
  const columns: Column[] = [
    { key: "s", type: "string" },
    { key: "at", type: "datetime" },
  ];
  const rows = [
    { s: "Alpha", at: "2026-01-01T00:00:00Z" },
    { s: "beta", at: "2026-02-01T00:00:00Z" },
    { s: "gamma", at: "2026-03-01T00:00:00Z" },
  ];

  test("different conditions on one column are each tried", () => {
    const filtered = filterRows(rows, columns, [
      {
        id: "f",
        type: "search",
        conditions: [
          { field: "s", op: "contains", value: "ALPHA" },
          { field: "s", op: "contains", value: "ALPHA" },
          { field: "s", op: "eq", value: "beta" },
          { field: "s", op: "in", value: ["gamma"] },
        ],
      },
    ]);
    expect(filtered).toEqual(rows);
    const ranged = filterRows(rows, columns, [
      {
        id: "d",
        type: "date_range",
        conditions: [
          { field: "at", op: "range", value: { lt: "2026-01-15T00:00:00Z" } },
          { field: "at", op: "range", value: { gte: "2026-02-15T00:00:00Z" } },
        ],
      },
    ]);
    expect(ranged).toEqual([rows[0]!, rows[2]!]);
  });

  test("a condition repeated many times costs no more than once", () => {
    const many = Array.from({ length: 20_000 }, () => ({ s: "row", at: "2026-01-01T00:00:00Z" }));
    const conditions = Array.from({ length: 20_000 }, () => ({
      field: "s",
      op: "contains" as const,
      value: "absent",
    }));
    const start = performance.now();
    expect(filterRows(many, columns, [{ id: "f", type: "search", conditions }])).toEqual([]);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
