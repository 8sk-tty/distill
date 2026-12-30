import { describe, expect, test } from "bun:test";
import * as root from "../src/index.ts";
import { applyTransform, type Column, type Row, type Transform } from "../src/index.ts";
import {
  checkTransform,
  collatorFor,
  DEFAULT_SORT_LOCALE,
  matchOp,
  opValueProblem,
  sortRows,
} from "../src/internal.ts";

const cols = (...c: [string, Column["type"]][]): Column[] =>
  c.map(([key, type]) => ({ key, type }));
const ids = (r: readonly Row[]) => r.map((x) => x.id);

const COLUMNS = cols(
  ["id", "string"],
  ["region", "string"],
  ["sales", "number"],
  ["on", "boolean"],
  ["day", "date"],
  ["at", "datetime"],
);
const ROWS: Row[] = [
  {
    id: "a",
    region: "East",
    sales: 100,
    on: true,
    day: "2026-10-01",
    at: "2026-10-01T09:00:00+09:00",
  },
  { id: "b", region: "west", sales: 80, on: false, day: "2026-11-01", at: "2026-10-01T01:00:00Z" },
  { id: "c", region: "East", sales: 120, on: true, day: "2026-09-01", at: "2026-10-02T00:00:00Z" },
  { id: "d", region: null, sales: null, on: null, day: null, at: null },
  { id: "e", region: "north" },
];

const run = (transform: Transform, rows: readonly Row[] = ROWS, columns = COLUMNS) =>
  applyTransform({ columns, rows }, transform);

describe("applyTransform: order and shape", () => {
  test("no transform returns the dataset as it is", () => {
    const out = applyTransform({ columns: COLUMNS, rows: ROWS }, undefined);
    expect(out.rows).toBe(ROWS);
    expect(out.columns).toBe(COLUMNS);
  });

  test("an empty transform changes nothing", () => {
    expect(ids(run({}).rows)).toEqual(["a", "b", "c", "d", "e"]);
  });

  test("the order is filter, then sort, then limit, then pick", () => {
    const out = run({
      filter: [{ field: "sales", op: "gte", value: 80 }],
      sort: [{ field: "sales", dir: "desc" }],
      limit: 2,
      pick: ["sales", "id"],
    });
    // Filtering first leaves a, b, c. Sorting gives c, a, b. Limit keeps c, a.
    expect(ids(out.rows)).toEqual(["c", "a"]);
    // pick narrows and orders the columns, in the order the transform names them.
    expect(out.columns.map((c) => c.key)).toEqual(["sales", "id"]);
  });

  test("limit applies after the sort (not before the filter)", () => {
    const out = run({
      filter: [{ field: "region", op: "eq", value: "East" }],
      sort: [{ field: "sales", dir: "asc" }],
      limit: 1,
    });
    expect(ids(out.rows)).toEqual(["a"]);
  });

  test("pick keeps the rows as they are, so a row detail can still read other columns", () => {
    const out = run({ pick: ["id"] });
    expect(out.rows).toBe(ROWS);
    expect(out.columns).toEqual([{ key: "id", type: "string" }]);
  });

  test("the input rows and columns are never mutated", () => {
    const rows = ROWS.map((r) => Object.freeze({ ...r }));
    const columns = Object.freeze(COLUMNS.map((c) => Object.freeze({ ...c })));
    const out = applyTransform(
      { columns, rows },
      {
        filter: [{ field: "sales", op: "gt", value: 1 }],
        sort: [{ field: "sales", dir: "desc" }],
        limit: 2,
        pick: ["id"],
      },
    );
    expect(ids(out.rows)).toEqual(["c", "a"]);
    expect(ids(rows)).toEqual(["a", "b", "c", "d", "e"]);
  });

  test("limit larger than the row count keeps every row", () => {
    expect(run({ limit: 10_000 }).rows).toHaveLength(5);
  });
});

describe("applyTransform: filter ops", () => {
  const pick = (t: Transform) => ids(run(t).rows);

  test("eq / ne on strings are exact and case-sensitive", () => {
    expect(pick({ filter: [{ field: "region", op: "eq", value: "East" }] })).toEqual(["a", "c"]);
    expect(pick({ filter: [{ field: "region", op: "eq", value: "east" }] })).toEqual([]);
    // null and missing cells never match ne with a value.
    expect(pick({ filter: [{ field: "region", op: "ne", value: "East" }] })).toEqual(["b", "e"]);
  });

  test("in matches any listed value", () => {
    expect(
      pick({ filter: [{ field: "region", op: "in", value: ["West", "west", "north"] }] }),
    ).toEqual(["b", "e"]);
    expect(pick({ filter: [{ field: "sales", op: "in", value: [100, 120] }] })).toEqual(["a", "c"]);
  });

  test("gt / gte / lt / lte compare numbers numerically", () => {
    expect(pick({ filter: [{ field: "sales", op: "gt", value: 100 }] })).toEqual(["c"]);
    expect(pick({ filter: [{ field: "sales", op: "gte", value: 100 }] })).toEqual(["a", "c"]);
    expect(pick({ filter: [{ field: "sales", op: "lt", value: 100 }] })).toEqual(["b"]);
    expect(pick({ filter: [{ field: "sales", op: "lte", value: 100 }] })).toEqual(["a", "b"]);
  });

  test("dates compare by value and datetimes by instant", () => {
    expect(pick({ filter: [{ field: "day", op: "gte", value: "2026-10-01" }] })).toEqual([
      "a",
      "b",
    ]);
    // 09:00+09:00 is 00:00Z, before 01:00Z, although the strings sort the other way.
    expect(pick({ filter: [{ field: "at", op: "lt", value: "2026-10-01T01:00:00Z" }] })).toEqual([
      "a",
    ]);
    expect(pick({ filter: [{ field: "day", op: "eq", value: "2026-11-01" }] })).toEqual(["b"]);
  });

  test("boolean columns take eq / ne", () => {
    expect(pick({ filter: [{ field: "on", op: "eq", value: true }] })).toEqual(["a", "c"]);
    expect(pick({ filter: [{ field: "on", op: "ne", value: true }] })).toEqual(["b"]);
  });

  test("contains is case-insensitive and for string columns only", () => {
    expect(pick({ filter: [{ field: "region", op: "contains", value: "EAS" }] })).toEqual([
      "a",
      "c",
    ]);
    expect(pick({ filter: [{ field: "region", op: "contains", value: "or" }] })).toEqual(["e"]);
  });

  test("contains uses toLowerCase, not a locale rule (Turkish dotted I)", () => {
    const rows: Row[] = [{ id: "x", name: "ISTANBUL" }];
    const c = cols(["id", "string"], ["name", "string"]);
    const out = run({ filter: [{ field: "name", op: "contains", value: "ist" }] }, rows, c);
    expect(ids(out.rows)).toEqual(["x"]);
  });

  test("filters are ANDed", () => {
    expect(
      pick({
        filter: [
          { field: "region", op: "eq", value: "East" },
          { field: "sales", op: "gt", value: 100 },
        ],
      }),
    ).toEqual(["c"]);
  });

  test("eq null keeps missing cells, ne null keeps present cells", () => {
    expect(pick({ filter: [{ field: "sales", op: "eq", value: null }] })).toEqual(["d", "e"]);
    expect(pick({ filter: [{ field: "sales", op: "ne", value: null }] })).toEqual(["a", "b", "c"]);
  });

  test("null and missing cells never match a comparison", () => {
    expect(pick({ filter: [{ field: "sales", op: "lt", value: 1_000 }] })).toEqual(["a", "b", "c"]);
  });

  test("a cell that does not fit its column type counts as missing", () => {
    const rows: Row[] = [
      { id: "ok", n: 1 },
      { id: "bad", n: "1" },
    ];
    const c = cols(["id", "string"], ["n", "number"]);
    expect(ids(run({ filter: [{ field: "n", op: "gte", value: 0 }] }, rows, c).rows)).toEqual([
      "ok",
    ]);
    expect(ids(run({ filter: [{ field: "n", op: "eq", value: null }] }, rows, c).rows)).toEqual([
      "bad",
    ]);
  });
});

describe("applyTransform: sort", () => {
  test("sorts by several keys, nulls last in both directions, stable", () => {
    const out = run({
      sort: [
        { field: "region", dir: "asc" },
        { field: "sales", dir: "desc" },
      ],
    });
    expect(ids(out.rows)).toEqual(["c", "a", "e", "b", "d"]);
    const desc = run({ sort: [{ field: "sales", dir: "desc" }] });
    expect(ids(desc.rows)).toEqual(["c", "a", "b", "d", "e"]);
  });

  test("the locale option is used for strings", () => {
    const rows: Row[] = [{ id: "z" }, { id: "ä" }, { id: "a" }];
    const c = cols(["id", "string"]);
    const t: Transform = { sort: [{ field: "id", dir: "asc" }] };
    expect(ids(applyTransform({ columns: c, rows }, t, { locale: "de" }).rows)).toEqual([
      "a",
      "ä",
      "z",
    ]);
    expect(ids(applyTransform({ columns: c, rows }, t, { locale: "sv" }).rows)).toEqual([
      "a",
      "z",
      "ä",
    ]);
  });
});

describe("applyTransform: bad parts are skipped, never thrown", () => {
  test("an unknown column in filter / sort / pick is ignored", () => {
    const out = run({
      filter: [{ field: "nope", op: "eq", value: 1 }],
      sort: [{ field: "nope", dir: "asc" }],
      pick: ["nope", "id"],
    });
    expect(ids(out.rows)).toEqual(["a", "b", "c", "d", "e"]);
    expect(out.columns.map((c) => c.key)).toEqual(["id"]);
  });

  test("a pick with no known column is ignored (all columns stay)", () => {
    expect(run({ pick: ["nope"] }).columns).toEqual(COLUMNS);
  });

  test("a condition whose op or value does not fit the column is ignored", () => {
    const out = run({
      filter: [
        { field: "region", op: "gt", value: "a" },
        { field: "sales", op: "contains", value: "1" },
        { field: "sales", op: "in", value: "oops" as never },
      ],
    });
    expect(out.rows).toHaveLength(5);
  });
});

describe("checkTransform", () => {
  test("a clean transform has no problems and is returned as it is", () => {
    const t: Transform = { filter: [{ field: "sales", op: "gt", value: 1 }], limit: 3 };
    const r = checkTransform(COLUMNS, t);
    expect(r.problems).toEqual([]);
    expect(r.transform).toEqual(t);
  });

  test("an unknown column is column_not_found, a misfit is transform_invalid, at the entry", () => {
    const r = checkTransform(COLUMNS, {
      filter: [
        { field: "nope", op: "eq", value: 1 },
        { field: "region", op: "gt", value: "a" },
        { field: "sales", op: "gt", value: 5 },
      ],
      sort: [{ field: "nope", dir: "asc" }],
      pick: ["id", "nope"],
    });
    expect(r.problems.map((p) => [p.code, p.path])).toEqual([
      ["column_not_found", ["filter", 0, "field"]],
      ["transform_invalid", ["filter", 1]],
      ["column_not_found", ["sort", 0, "field"]],
      ["column_not_found", ["pick", 1]],
    ]);
    expect(r.transform).toEqual({ filter: [{ field: "sales", op: "gt", value: 5 }], pick: ["id"] });
  });

  test("dropping every part leaves no transform at all", () => {
    const r = checkTransform(COLUMNS, { filter: [{ field: "nope", op: "eq", value: 1 }] });
    expect(r.transform).toBeUndefined();
  });

  test("an empty transform is kept as it is", () => {
    expect(checkTransform(COLUMNS, {}).transform).toEqual({});
  });
});

describe("opValueProblem (one rule for conditional formats and transforms)", () => {
  const ok = (op: string, type: Column["type"], value: unknown) =>
    expect(opValueProblem(op as never, type, value)).toBeUndefined();
  const bad = (op: string, type: Column["type"], value: unknown) =>
    expect(typeof opValueProblem(op as never, type, value)).toBe("string");

  test("number columns", () => {
    ok("gt", "number", 1);
    ok("eq", "number", 1);
    ok("in", "number", [1, 2]);
    ok("between", "number", [1, 2]);
    ok("between", "number", [2, 2]);
    bad("gt", "number", "1");
    bad("gt", "number", Number.NaN);
    bad("contains", "number", "1");
    bad("between", "number", [3, 2]);
    bad("between", "number", [1]);
    bad("between", "string", [1, 2]);
  });

  test("string columns take eq, ne, in, contains only", () => {
    ok("eq", "string", "a");
    ok("ne", "string", "a");
    ok("in", "string", ["a", "b"]);
    ok("contains", "string", "a");
    // Counted in characters, not UTF-16 units.
    ok("contains", "string", "😀".repeat(200));
    bad("contains", "string", "a".repeat(201));
    bad("gt", "string", "a");
    bad("lte", "string", "a");
    bad("eq", "string", 1);
    bad("in", "string", "a");
    bad("in", "string", []);
    bad("in", "string", [1]);
  });

  test("boolean columns take eq and ne, with a boolean or the strings true / false", () => {
    ok("eq", "boolean", true);
    ok("ne", "boolean", false);
    ok("eq", "boolean", "true");
    ok("eq", "boolean", "false");
    bad("eq", "boolean", "yes");
    bad("gt", "boolean", true);
    bad("in", "boolean", [true]);
  });

  test("date and datetime columns take ISO values", () => {
    ok("gt", "date", "2026-10-01");
    ok("in", "date", ["2026-10-01"]);
    ok("lte", "datetime", "2026-10-01T00:00:00Z");
    bad("gt", "date", "2026-13-01");
    bad("gt", "date", "yesterday");
    bad("gt", "datetime", "2026-10-01");
    bad("contains", "date", "2026");
  });

  test("null is allowed for eq and ne only", () => {
    ok("eq", "number", null);
    ok("ne", "string", null);
    bad("gt", "number", null);
    bad("contains", "string", null);
    bad("in", "string", null);
  });

  test("in takes 1 to 100 values", () => {
    ok(
      "in",
      "number",
      Array.from({ length: 100 }, (_, i) => i),
    );
    bad(
      "in",
      "number",
      Array.from({ length: 101 }, (_, i) => i),
    );
  });

  test("an array value is not valid for a scalar op", () => {
    bad("eq", "number", [1]);
    bad("gt", "number", [1]);
  });
});

describe("matchOp", () => {
  test("agrees with the rule: a misfit never matches and never throws", () => {
    expect(matchOp("gt", "string", "b", "a")).toBe(false);
    expect(matchOp("gt", "number", 5, "1")).toBe(false);
    expect(matchOp("eq", "number", 5, [5])).toBe(false);
    expect(matchOp("between", "string", "b", [1, 2])).toBe(false);
  });

  test("between is inclusive on both ends", () => {
    expect(matchOp("between", "number", 1, [1, 3])).toBe(true);
    expect(matchOp("between", "number", 3, [1, 3])).toBe(true);
    expect(matchOp("between", "number", 3.1, [1, 3])).toBe(false);
    expect(matchOp("between", "number", null, [1, 3])).toBe(false);
  });

  test("boolean columns accept the strings true / false as the value", () => {
    expect(matchOp("eq", "boolean", true, "true")).toBe(true);
    expect(matchOp("eq", "boolean", false, "true")).toBe(false);
    expect(matchOp("ne", "boolean", false, "true")).toBe(true);
  });

  test("datetimes compare as instants, whatever the offset (m3.md 3.11)", () => {
    // 09:00+09:00 is 00:00Z: before 01:00Z by instant, although the strings sort the other way.
    expect(matchOp("lt", "datetime", "2024-01-01T09:00:00+09:00", "2024-01-01T01:00:00Z")).toBe(
      true,
    );
    expect(matchOp("gt", "datetime", "2024-01-01T09:00:00+09:00", "2024-01-01T01:00:00Z")).toBe(
      false,
    );
    // The same instant written with two offsets is equal.
    expect(matchOp("eq", "datetime", "2024-01-01T09:00:00+09:00", "2024-01-01T00:00:00Z")).toBe(
      true,
    );
    // A date alone is UTC midnight.
    expect(matchOp("eq", "date", "2024-01-01", "2024-01-01")).toBe(true);
    expect(matchOp("lt", "date", "2024-01-01", "2024-01-02")).toBe(true);
  });

  test("a missing cell matches nothing but eq null", () => {
    expect(matchOp("ne", "number", null, 1)).toBe(false);
    expect(matchOp("eq", "number", undefined, null)).toBe(true);
    expect(matchOp("ne", "number", undefined, null)).toBe(false);
    expect(matchOp("ne", "number", 1, null)).toBe(true);
  });
});

describe("sortRows (the comparator shared with the react package)", () => {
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

  test("a cell that does not match the column type is reported, null / missing are not", () => {
    const rows: Row[] = [
      { id: "a", n: null },
      { id: "b" },
      { id: "c", n: "oops" },
      { id: "d", n: Number.NaN },
    ];
    const c = cols(["id", "string"], ["n", "number"]);
    expect(sortRows(rows, c, [{ field: "n", dir: "asc" }]).mismatchColumns).toEqual([1]);
    expect(sortRows(rows.slice(0, 2), c, [{ field: "n", dir: "asc" }]).mismatchColumns).toEqual([]);
  });

  test("an invalid locale falls back instead of throwing", () => {
    const rows: Row[] = [{ id: "b" }, { id: "a" }];
    const out = sortRows(rows, cols(["id", "string"]), [{ field: "id", dir: "asc" }], {
      locale: "not a locale!!",
    });
    expect(ids(out.rows)).toEqual(["a", "b"]);
    expect(DEFAULT_SORT_LOCALE).toBe("en-US");
    expect(collatorFor(undefined)).toBe(collatorFor(DEFAULT_SORT_LOCALE));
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
    const out = sortRows(rows, cols(["id", "string"], ["f", "boolean"]), [
      { field: "f", dir: "asc" },
    ]);
    expect(ids(out.rows)).toEqual(["f", "t"]);
  });

  test("a field that is not a column is ignored", () => {
    const rows: Row[] = [{ id: "b" }, { id: "a" }];
    const out = sortRows(rows, cols(["id", "string"]), [{ field: "nope", dir: "asc" }]);
    expect(out.rows).toBe(rows);
  });
});

describe("public surface", () => {
  test("the root export has applyTransform but not the internal helpers", () => {
    expect(typeof root.applyTransform).toBe("function");
    expect("matchOp" in root).toBe(false);
    expect("sortRows" in root).toBe(false);
    expect("opValueProblem" in root).toBe(false);
    expect("checkTransform" in root).toBe(false);
  });
});

test("a text that reads like the internal marker sorts as any other text", () => {
  const columns = [{ key: "s", type: "string" as const }];
  const r = sortRows([{ s: "zebra" }, { s: "mismatch" }, { s: "apple" }], columns, [
    { field: "s", dir: "asc" },
  ]);
  expect(r.rows.map((row) => row.s)).toEqual(["apple", "mismatch", "zebra"]);
  expect(r.mismatchColumns).toEqual([]);
});
