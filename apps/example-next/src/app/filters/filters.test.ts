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
  test("replaces the parameters of the filters that changed, and no other parameter", () => {
    const params = new URLSearchParams(
      "f.tab=2&ref=mail&f.region=North&f.region=South&f.year=2025",
    );
    const before = { region: ["North", "South"], year: "2025" };
    writeFilterParams(params, ["region", "year"], before, { region: ["East"], year: "" });
    expect(params.getAll("f.region")).toEqual(["East"]);
    expect(params.getAll("f.year")).toEqual([""]);
    expect(params.getAll("f.tab")).toEqual(["2"]);
    expect(params.getAll("ref")).toEqual(["mail"]);
  });

  test("a filter that did not change keeps what the URL has now, even if that is newer", () => {
    // The page still showed year 2026 and North when the user picked East; the URL already holds
    // a year of "" and a channel that were written after the page's last update.
    const params = new URLSearchParams("f.region=North&f.year=&f.channel=Online");
    const shown = { region: ["North"], year: "2026" };
    writeFilterParams(params, ["region", "year", "channel"], shown, {
      region: ["North", "East"],
      year: "2026",
    });
    expect(params.getAll("f.region")).toEqual(["North", "East"]);
    expect(params.getAll("f.year")).toEqual([""]);
    expect(params.getAll("f.channel")).toEqual(["Online"]);
  });

  test("a filter that was never touched is not added, and a cleared one stays, empty", () => {
    const params = new URLSearchParams("f.region=North");
    const before = { region: ["North"], year: "2026", period: { from: "2025-04-01" } };
    writeFilterParams(params, ["region", "year", "period"], before, { ...before, year: "" });
    expect(params.getAll("f.year")).toEqual([""]);
    expect(params.has("f.period")).toBe(false);
  });

  test("a value that is gone from `after` is removed from the URL", () => {
    const params = new URLSearchParams("f.channel=Online&f.q=abc");
    writeFilterParams(params, ["channel", "q"], { channel: "Online", q: "abc" }, { q: "abc" });
    expect(params.has("f.channel")).toBe(false);
    expect(params.getAll("f.q")).toEqual(["abc"]);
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
    const opened = filtersFromParams(FILTERS, params);
    writeFilterParams(params, ["region", "year", "period"], opened, filters);
    expect(filtersFromParams(FILTERS, params)).toEqual(filters);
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
