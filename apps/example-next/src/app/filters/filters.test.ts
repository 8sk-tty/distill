// The URL helpers and the resolver of /filters, without a browser (`bun test`). The page itself is
// covered by e2e/tests/next-filters.spec.ts. This file is left out of the Next tsconfig (no
// `bun:test` types in this package).
import { describe, expect, test } from "bun:test";
import { filtersFromParams, writeFilterParams } from "./filter-params";
import { orders } from "./orders";

const FILTERS = [
  { id: "region", type: "multi_select" },
  { id: "year", type: "select", defaultValue: "2026" },
  { id: "period", type: "date_range", defaultValue: { from: "2025-04-01" } },
];

describe("writeFilterParams", () => {
  test("sets the parameter of every filter from the values, and touches no other parameter", () => {
    const params = new URLSearchParams(
      "f.tab=2&ref=mail&f.region=North&f.region=South&f.year=2025",
    );
    writeFilterParams(params, FILTERS, {
      region: ["East"],
      year: "",
      period: { from: "2025-04-01" },
    });
    expect(params.getAll("f.region")).toEqual(["East"]);
    expect(params.getAll("f.year")).toEqual([""]);
    expect(params.getAll("f.tab")).toEqual(["2"]);
    expect(params.getAll("ref")).toEqual(["mail"]);
  });

  test("the result depends on the values only, not on what the URL held before", () => {
    // Whatever an older write or Next's history update left in the address bar.
    const values = { region: ["North", "East"], year: "2025", period: { from: "2025-04-01" } };
    const written = (search: string) => {
      const params = new URLSearchParams(search);
      writeFilterParams(params, FILTERS, values);
      return [...params].map(([name, value]) => `${name}=${value}`).sort();
    };
    const expected = ["f.region=East", "f.region=North", "f.year=2025", "ref=mail"];
    expect(written("ref=mail")).toEqual(expected);
    expect(written("ref=mail&f.region=South&f.year=")).toEqual(expected);
    expect(written("f.region=North&f.region=East&f.year=2025&ref=mail&f.period=")).toEqual(
      expected,
    );
  });

  test("a filter that has no value, or its default, gets no parameter", () => {
    const params = new URLSearchParams("f.region=North&f.year=2025&f.period=2025-06-01..");
    const values = { year: "2026", period: { from: "2025-04-01" } };
    writeFilterParams(params, FILTERS, values);
    expect(params.has("f.region")).toBe(false);
    expect(params.has("f.year")).toBe(false);
    expect(params.has("f.period")).toBe(false);
  });

  test("a cleared filter that has a default stays in the URL, empty", () => {
    const params = new URLSearchParams();
    writeFilterParams(params, FILTERS, { year: "", period: {} });
    expect(params.getAll("f.year")).toEqual([""]);
    expect(params.getAll("f.period")).toEqual([""]);
    expect(params.has("f.region")).toBe(false);
  });

  test("a multi_select is written in the order of its values", () => {
    const params = new URLSearchParams();
    writeFilterParams(params, FILTERS, {
      region: ["South", "North"],
      year: "2026",
      period: { from: "2025-04-01" },
    });
    expect(params.getAll("f.region")).toEqual(["South", "North"]);
  });
});

describe("filtersFromParams", () => {
  test("reads only the filters of the document, and gives a missing one its default", () => {
    const params = new URLSearchParams("f.region=North&f.region=East&f.tab=2");
    expect(filtersFromParams(FILTERS, params)).toEqual({
      region: ["North", "East"],
      year: "2026",
      period: { from: "2025-04-01" },
    });
  });

  test("an empty parameter is a cleared filter: the default does not come back", () => {
    const params = new URLSearchParams("f.year=&f.period=");
    expect(filtersFromParams(FILTERS, params)).toEqual({ year: "", period: {} });
  });

  test("a URL written by writeFilterParams reads back as the same filters", () => {
    const filters = {
      region: ["East"],
      year: "",
      period: { from: "2025-06-01", to: "2025-12-31" },
    };
    const params = new URLSearchParams();
    writeFilterParams(params, FILTERS, filters);
    expect(filtersFromParams(FILTERS, params)).toEqual(filters);
  });

  test("a cleared multi_select that has a default reads back as an empty selection", () => {
    // Without a default a cleared multi_select has no parameter, and a missing parameter reads back
    // as a missing key: only a filter with a default needs the empty `f.region=`.
    const withDefault = [{ id: "region", type: "multi_select", defaultValue: ["North"] }];
    for (const cleared of [{ region: [] }, {}]) {
      const params = new URLSearchParams();
      writeFilterParams(params, withDefault, cleared);
      expect(params.getAll("f.region")).toEqual([""]);
      expect(filtersFromParams(withDefault, params)).toEqual({ region: [] });
    }
  });
});

describe("orders resolver", () => {
  const query = (extra: object = {}) => ({
    sourceKey: "orders",
    page: 0,
    pageSize: 5,
    purpose: "screen" as const,
    signal: new AbortController().signal,
    ...extra,
  });

  test("sorts by an allowed column across pages, and ignores an unknown one", async () => {
    const sort = [{ field: "amount", dir: "desc" as const }];
    const first = await orders(query({ sort }));
    const second = await orders(query({ sort, page: 1 }));
    const amounts = [...first.rows, ...second.rows].map((row) => Number(row.amount));
    expect(amounts).toEqual([...amounts].sort((a, b) => b - a));
    expect(first.total).toBe(240);

    const unsorted = await orders(query());
    for (const field of ["nope", "__proto__", "toString"]) {
      expect(await orders(query({ sort: [{ field, dir: "asc" }] }))).toEqual(unsorted);
    }
  });

  test("refuses a purpose it does not know", async () => {
    for (const purpose of ["screen", "print", "export"]) {
      expect((await orders(query({ purpose }))).total).toBe(240);
    }
    await expect(orders(query({ purpose: "audit" }))).rejects.toThrow();
  });
});
