// Filter state values -> ResolvedFilter[] (ADR 0002 D-1, D-5).
import { describe, expect, test } from "bun:test";
import { isDatasetFiltered, resolveDatasetFilters } from "../src/data/filtered.ts";
import type { FilterState, ResolvedFilter } from "../src/types.ts";
import { filterDocument, state } from "./data-filter-helpers.ts";

const bind = (...fields: string[]) => fields.map((field) => ({ dataset: "orders", field }));
const select = { id: "sel", type: "select", options: ["1", "2.5"], bindings: bind("name") };
const selectN = { id: "selN", type: "select", options: ["1", "2.5"], bindings: bind("n") };
const multi = { id: "multi", type: "multi_select", options: ["1", "2.5"], bindings: bind("name") };
const multiN = { id: "multiN", type: "multi_select", options: ["1", "2.5"], bindings: bind("n") };
const days = { id: "days", type: "date_range", bindings: bind("day") };
const times = { id: "times", type: "date_range", bindings: bind("at") };
const search = { id: "q", type: "search", bindings: bind("name", "note") };
const ALL = [select, selectN, multi, multiN, days, times, search];

function resolve(filters: FilterState, timezone?: string, defs: unknown[] = ALL): ResolvedFilter[] {
  const document = filterDocument(defs, { timezone });
  return resolveDatasetFilters("orders", { document, state: state(filters) });
}
const conditions = (filters: FilterState, timezone?: string) =>
  resolve(filters, timezone)[0]?.conditions;

describe("encoding (D-1)", () => {
  test("select: eq with a string on a string column, a number on a number column", () => {
    expect(resolve({ sel: "2.5" })).toEqual([
      { id: "sel", type: "select", conditions: [{ field: "name", op: "eq", value: "2.5" }] },
    ]);
    expect(conditions({ selN: "2.5" })).toEqual([{ field: "n", op: "eq", value: 2.5 }]);
  });

  test("multi_select: in with strings or numbers", () => {
    expect(conditions({ multi: ["1", "2.5"] })).toEqual([
      { field: "name", op: "in", value: ["1", "2.5"] },
    ]);
    expect(conditions({ multiN: ["1", "2.5"] })).toEqual([
      { field: "n", op: "in", value: [1, 2.5] },
    ]);
  });

  test("number columns take the JSON number grammar only", () => {
    for (const bad of ["abc", "0x10", " 1", "1 ", "01", "+1", ".5", "1.", "Infinity", "1e999"])
      expect(resolve({ selN: bad })).toEqual([]);
    expect(conditions({ selN: "-1.5e2" })).toEqual([{ field: "n", op: "eq", value: -150 }]);
    expect(conditions({ multiN: ["abc", "1"] })).toEqual([{ field: "n", op: "in", value: [1] }]);
    expect(resolve({ multiN: ["abc"] })).toEqual([]);
  });

  test("search: contains on every bound column, in binding order, the text as typed", () => {
    expect(resolve({ q: " Ab " })).toEqual([
      {
        id: "q",
        type: "search",
        conditions: [
          { field: "name", op: "contains", value: " Ab " },
          { field: "note", op: "contains", value: " Ab " },
        ],
      },
    ]);
  });

  test("date column: gte is the start day, lt is the day after the end", () => {
    expect(conditions({ days: { from: "2026-01-01", to: "2026-01-31" } })).toEqual([
      { field: "day", op: "range", value: { gte: "2026-01-01", lt: "2026-02-01" } },
    ]);
    expect(conditions({ days: { to: "2028-02-28" } })).toEqual([
      { field: "day", op: "range", value: { lt: "2028-02-29" } },
    ]);
    expect(conditions({ days: { to: "2026-12-31" } })).toEqual([
      { field: "day", op: "range", value: { lt: "2027-01-01" } },
    ]);
    expect(conditions({ days: { from: "2026-03-05" } })).toEqual([
      { field: "day", op: "range", value: { gte: "2026-03-05" } },
    ]);
  });

  test("the end of the calendar has no upper bound", () => {
    expect(conditions({ days: { from: "2026-01-01", to: "9999-12-31" } })).toEqual([
      { field: "day", op: "range", value: { gte: "2026-01-01" } },
    ]);
  });
});

describe("datetime ranges use the day bounds of meta.timezone", () => {
  const range = (from: string, to: string, timezone?: string) =>
    conditions({ times: { from, to } }, timezone);
  const expected = (gte: string, lt: string) => [
    { field: "at", op: "range" as const, value: { gte, lt } },
  ];

  test("missing or invalid time zone: UTC", () => {
    const utc = expected("2026-01-01T00:00:00+00:00", "2026-01-02T00:00:00+00:00");
    expect(range("2026-01-01", "2026-01-01")).toEqual(utc);
    expect(range("2026-01-01", "2026-01-01", "Mars/Olympus")).toEqual(utc);
  });

  test("a zone ahead of UTC with minutes", () => {
    expect(range("2026-01-01", "2026-01-01", "Asia/Kolkata")).toEqual(
      expected("2026-01-01T00:00:00+05:30", "2026-01-02T00:00:00+05:30"),
    );
  });

  test("America/Los_Angeles: the day the clocks go forward (23 hours)", () => {
    expect(range("2026-03-08", "2026-03-08", "America/Los_Angeles")).toEqual(
      expected("2026-03-08T00:00:00-08:00", "2026-03-09T00:00:00-07:00"),
    );
  });

  test("America/Los_Angeles: the day the clocks go back (25 hours)", () => {
    expect(range("2026-11-01", "2026-11-01", "America/Los_Angeles")).toEqual(
      expected("2026-11-01T00:00:00-07:00", "2026-11-02T00:00:00-08:00"),
    );
  });

  test("a day whose midnight is skipped starts at its first instant", () => {
    // Cuba moves from 00:00 to 01:00 on 2026-03-08.
    expect(range("2026-03-08", "2026-03-08", "America/Havana")).toEqual(
      expected("2026-03-08T01:00:00-04:00", "2026-03-09T00:00:00-04:00"),
    );
  });

  test("a day whose midnight happens twice starts at the first one", () => {
    // The Azores move from 01:00 back to 00:00 on 2026-10-25.
    expect(range("2026-10-25", "2026-10-25", "Atlantic/Azores")).toEqual(
      expected("2026-10-25T00:00:00+00:00", "2026-10-26T00:00:00-01:00"),
    );
  });

  test("one open end", () => {
    expect(conditions({ times: { to: "2026-01-01" } }, "Asia/Tokyo")).toEqual([
      { field: "at", op: "range", value: { lt: "2026-01-02T00:00:00+09:00" } },
    ]);
  });
});

describe("what yields no condition", () => {
  test("empty values", () => {
    const empty: FilterState[] = [
      { sel: "" },
      { selN: "" },
      { multi: [] },
      { days: {} },
      { q: "" },
      { q: "  \t　 " },
    ];
    for (const filters of empty) expect(resolve(filters)).toEqual([]);
    expect(resolve({})).toEqual([]);
    expect(
      resolveDatasetFilters("orders", { document: filterDocument(ALL), state: state() }),
    ).toEqual([]);
  });

  test("wrong shapes and impossible dates never throw", () => {
    const bad: [string, unknown][] = [
      ["sel", 5],
      ["sel", ["1"]],
      ["sel", null],
      ["sel", undefined],
      ["multi", "1"],
      ["multi", [5, null]],
      ["multi", {}],
      ["days", "2026-01-01"],
      ["days", ["2026-01-01"]],
      ["days", null],
      ["days", { from: 20260101 }],
      ["days", { from: "2026-02-30" }],
      ["days", { from: "2026-01-01", to: "soon" }],
      ["days", { from: "" }],
      ["days", { from: "2026-02-01", to: "2026-01-01" }],
      ["days", { from: "2026-01-01", until: "2026-02-01" }],
      ["times", { to: "2026-13-01" }],
      ["q", { from: "x" }],
      ["q", 0],
    ];
    for (const [id, value] of bad)
      expect([id, value, resolve({ [id]: value } as FilterState)]).toEqual([id, value, []]);
  });

  test("a value that throws when read", () => {
    const filters = Object.defineProperty({}, "sel", {
      enumerable: true,
      get() {
        throw new Error("no");
      },
    });
    expect(resolve(filters)).toEqual([]);
  });

  test("only own keys of the state are read", () => {
    const inherited = Object.create({ sel: "1" }) as FilterState;
    expect(resolve(inherited)).toEqual([]);
    const proto = [{ ...select, id: "toString" }];
    expect(resolve({}, undefined, proto)).toEqual([]);
  });

  test("a url dataset, an unknown dataset, a dataset without a binding", () => {
    const document = filterDocument([
      {
        ...select,
        bindings: [
          { dataset: "u", field: "name" },
          { dataset: "inl", field: "name" },
        ],
      },
    ]);
    const source = { document, state: state({ sel: "1" }) };
    for (const id of ["u", "nope", "orders", "toString"])
      expect(resolveDatasetFilters(id, source)).toEqual([]);
    expect(resolveDatasetFilters("inl", source)).toHaveLength(1);
  });
});

describe("grouping and order", () => {
  test("only the bindings of the asked dataset; filters in document order", () => {
    const defs = [
      {
        ...search,
        bindings: [...search.bindings, { dataset: "inl", field: "name" }],
      },
      select,
      { ...days, bindings: [{ dataset: "inl", field: "day" }] },
    ];
    const document = filterDocument(defs);
    // State keys are in another order than the document.
    const source = { document, state: state({ days: { from: "2026-01-01" }, sel: "1", q: "a" }) };
    expect(resolveDatasetFilters("orders", source).map((f) => f.id)).toEqual(["q", "sel"]);
    expect(resolveDatasetFilters("orders", source)[0]?.conditions).toHaveLength(2);
    expect(resolveDatasetFilters("inl", source).map((f) => f.id)).toEqual(["q", "days"]);
    expect(resolveDatasetFilters("inl", source)[0]?.conditions).toHaveLength(1);
  });
});

describe("isDatasetFiltered", () => {
  const document = filterDocument([
    select,
    selectN,
    { ...search, id: "other", bindings: [{ dataset: "inl", field: "name" }] },
    { ...search, id: "remote", bindings: [{ dataset: "u", field: "name" }] },
  ]);
  const filtered = (id: string, filters?: FilterState) =>
    isDatasetFiltered(id, { document, state: state(filters) });

  test("true exactly while a filter with a value is bound to the dataset", () => {
    expect(filtered("orders")).toBe(false);
    expect(filtered("orders", {})).toBe(false);
    expect(filtered("orders", { sel: "" })).toBe(false);
    expect(filtered("orders", { sel: "1" })).toBe(true);
    expect(filtered("orders", { other: "a" })).toBe(false);
    expect(filtered("inl", { other: "a" })).toBe(true);
    expect(filtered("inl", { other: "   " })).toBe(false);
    expect(filtered("u", { remote: "a" })).toBe(false);
  });

  test("false when the value cannot filter any column", () => {
    expect(filtered("orders", { selN: "abc" })).toBe(false);
  });
});
