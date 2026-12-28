import { describe, expect, test } from "bun:test";
import type { Column, Row } from "@8sk-tty/distill-schema";
import { findMismatchColumns, sortRows } from "../src/data/compare.ts";

const cols = (...c: [string, Column["type"]][]): Column[] =>
  c.map(([key, type]) => ({ key, type }));
const ids = (r: readonly Row[]) => r.map((x) => x.id);

describe("sortRows (comparator)", () => {
  test("empty sort returns the same array and reports nothing", () => {
    const rows: Row[] = [
      { id: "a", n: 2 },
      { id: "b", n: 1 },
    ];
    const out = sortRows(rows, cols(["id", "string"], ["n", "number"]), []);
    expect(out.rows).toBe(rows);
    expect(out.mismatchColumns).toEqual([]);
  });

  test("numbers compare numerically, both directions; the input is not mutated", () => {
    const rows: Row[] = [
      { id: "a", n: 10 },
      { id: "b", n: 9 },
      { id: "c", n: 100 },
    ];
    const c = cols(["id", "string"], ["n", "number"]);
    expect(ids(sortRows(rows, c, [{ field: "n", dir: "asc" }]).rows)).toEqual(["b", "a", "c"]);
    expect(ids(sortRows(rows, c, [{ field: "n", dir: "desc" }]).rows)).toEqual(["c", "a", "b"]);
    expect(ids(rows)).toEqual(["a", "b", "c"]);
  });

  test("ties keep the original order (stable) in both directions", () => {
    const rows: Row[] = [
      { id: "a", n: 1 },
      { id: "b", n: 1 },
      { id: "c", n: 0 },
      { id: "d", n: 1 },
    ];
    const c = cols(["id", "string"], ["n", "number"]);
    expect(ids(sortRows(rows, c, [{ field: "n", dir: "asc" }]).rows)).toEqual(["c", "a", "b", "d"]);
    expect(ids(sortRows(rows, c, [{ field: "n", dir: "desc" }]).rows)).toEqual([
      "a",
      "b",
      "d",
      "c",
    ]);
  });

  test("null, missing keys and invalid cells go last in BOTH directions", () => {
    const rows: Row[] = [
      { id: "n1", n: null },
      { id: "a", n: 2 },
      { id: "miss" },
      { id: "bad", n: "x" },
      { id: "b", n: 1 },
    ];
    const c = cols(["id", "string"], ["n", "number"]);
    expect(ids(sortRows(rows, c, [{ field: "n", dir: "asc" }]).rows)).toEqual([
      "b",
      "a",
      "n1",
      "miss",
      "bad",
    ]);
    expect(ids(sortRows(rows, c, [{ field: "n", dir: "desc" }]).rows)).toEqual([
      "a",
      "b",
      "n1",
      "miss",
      "bad",
    ]);
  });

  test("a cell that does not match the column type is reported (column index), null / missing are not", () => {
    const rows: Row[] = [
      { id: "a", n: null },
      { id: "b" },
      { id: "c", n: "oops" },
      { id: "d", n: Number.NaN },
    ];
    const out = sortRows(rows, cols(["id", "string"], ["n", "number"]), [
      { field: "n", dir: "asc" },
    ]);
    expect(out.mismatchColumns).toEqual([1]);
    const clean = sortRows(rows.slice(0, 2), cols(["id", "string"], ["n", "number"]), [
      { field: "n", dir: "asc" },
    ]);
    expect(clean.mismatchColumns).toEqual([]);
  });

  test("strings use Intl.Collator of the given locale", () => {
    const rows: Row[] = [{ id: "z" }, { id: "ä" }, { id: "a" }];
    const c = cols(["id", "string"]);
    expect(ids(sortRows(rows, c, [{ field: "id", dir: "asc" }], { locale: "de" }).rows)).toEqual([
      "a",
      "ä",
      "z",
    ]);
    expect(ids(sortRows(rows, c, [{ field: "id", dir: "asc" }], { locale: "sv" }).rows)).toEqual([
      "a",
      "z",
      "ä",
    ]);
  });

  test("an invalid locale falls back instead of throwing", () => {
    const rows: Row[] = [{ id: "b" }, { id: "a" }];
    const out = sortRows(rows, cols(["id", "string"]), [{ field: "id", dir: "asc" }], {
      locale: "not a locale!!",
    });
    expect(ids(out.rows)).toEqual(["a", "b"]);
  });

  test("dates compare by value, datetimes by instant (not by string)", () => {
    const d: Row[] = [
      { id: "b", day: "2024-10-01" },
      { id: "a", day: "2024-02-01" },
      { id: "c", day: "2023-12-31" },
    ];
    expect(
      ids(
        sortRows(d, cols(["id", "string"], ["day", "date"]), [{ field: "day", dir: "asc" }]).rows,
      ),
    ).toEqual(["c", "a", "b"]);
    // 09:00+09:00 is 00:00Z, which is BEFORE 01:00Z although the string sorts after it.
    const t: Row[] = [
      { id: "z", at: "2024-01-01T01:00:00Z" },
      { id: "jst", at: "2024-01-01T09:00:00+09:00" },
    ];
    const c = cols(["id", "string"], ["at", "datetime"]);
    expect(ids(sortRows(t, c, [{ field: "at", dir: "asc" }]).rows)).toEqual(["jst", "z"]);
    expect(ids(sortRows(t, c, [{ field: "at", dir: "desc" }]).rows)).toEqual(["z", "jst"]);
  });

  test("an impossible date is an invalid cell: last, and reported", () => {
    const rows: Row[] = [
      { id: "bad", day: "2024-13-45" },
      { id: "ok", day: "2024-01-01" },
    ];
    const out = sortRows(rows, cols(["id", "string"], ["day", "date"]), [
      { field: "day", dir: "asc" },
    ]);
    expect(ids(out.rows)).toEqual(["ok", "bad"]);
    expect(out.mismatchColumns).toEqual([1]);
  });

  test("booleans: false before true", () => {
    const rows: Row[] = [
      { id: "t", f: true },
      { id: "f", f: false },
    ];
    expect(
      ids(
        sortRows(rows, cols(["id", "string"], ["f", "boolean"]), [{ field: "f", dir: "asc" }]).rows,
      ),
    ).toEqual(["f", "t"]);
  });

  test("several sort keys apply in order", () => {
    const rows: Row[] = [
      { id: "1", plan: "b", n: 1 },
      { id: "2", plan: "a", n: 1 },
      { id: "3", plan: "a", n: 5 },
      { id: "4", plan: "b", n: 9 },
    ];
    const c = cols(["id", "string"], ["plan", "string"], ["n", "number"]);
    expect(
      ids(
        sortRows(rows, c, [
          { field: "plan", dir: "asc" },
          { field: "n", dir: "desc" },
        ]).rows,
      ),
    ).toEqual(["3", "2", "4", "1"]);
  });

  test("a field that is not a column is ignored", () => {
    const rows: Row[] = [{ id: "b" }, { id: "a" }];
    const out = sortRows(rows, cols(["id", "string"]), [{ field: "nope", dir: "asc" }]);
    expect(out.rows).toBe(rows);
  });

  test("any string is a value of a string column, whatever it spells", () => {
    const rows: Row[] = [
      { id: "a", s: "zulu" },
      { id: "b", s: "mismatch" },
      { id: "c", s: "alpha" },
    ];
    const out = sortRows(rows, cols(["id", "string"], ["s", "string"]), [
      { field: "s", dir: "asc" },
    ]);
    expect(ids(out.rows)).toEqual(["c", "b", "a"]);
    expect(out.mismatchColumns).toEqual([]);
  });

  test("50k rows sort once, quickly enough", () => {
    const rows: Row[] = Array.from({ length: 50_000 }, (_, i) => ({
      id: `r${i}`,
      n: (i * 7919) % 50_000,
    }));
    const t = performance.now();
    const out = sortRows(rows, cols(["id", "string"], ["n", "number"]), [
      { field: "n", dir: "asc" },
    ]);
    expect(performance.now() - t).toBeLessThan(2000);
    expect(out.rows[0]?.n).toBe(0);
    expect(out.rows[49_999]?.n).toBe(49_999);
  });
});

describe("a column key that names a built-in object property", () => {
  test("a row without the cell is a missing value, not a type mismatch", () => {
    const columns: Column[] = [{ key: "constructor", label: "C", type: "string" }];
    const rows = [{}, { constructor: "b" }, { constructor: "a" }] as unknown as Row[];
    const sorted = sortRows(rows, columns, [{ field: "constructor", dir: "asc" }]);
    expect(sorted.rows).toEqual([rows[2], rows[1], rows[0]] as Row[]);
    expect(sorted.mismatchColumns).toEqual([]);
    expect(findMismatchColumns(rows, columns)).toEqual([]);
  });
});
