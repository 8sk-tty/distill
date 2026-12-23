/** Choices of select / multi_select filters (ADR 0002 D-5). */
import { describe, expect, test } from "bun:test";
import type { Filter, ParsedDocument } from "@8sk-tty/distill-schema";
import { barFilters, filtersWithOptions } from "../src/filters/options.ts";

const column = (key: string, type: "string" | "number") => ({ key, label: key, type });

const datasets = {
  sales: {
    status: "ok",
    dataset: {
      type: "inline",
      columns: [column("region", "string"), column("year", "number"), column("code", "string")],
      rows: [
        { region: "North", year: 2026, code: "1" },
        { region: "South", year: 2025, code: "1.0" },
        { region: null, year: null, code: null },
        { region: 7, year: "2024", code: 2 },
        { region: "North", year: 2026, code: "1" },
      ],
    },
  },
  more: {
    status: "ok",
    dataset: {
      type: "inline",
      columns: [column("area", "string")],
      rows: [{ area: "East" }, { area: "South" }],
    },
  },
  orders: {
    status: "ok",
    dataset: {
      type: "ref",
      sourceKey: "orders",
      columns: [column("region", "string"), column("year", "number")],
    },
  },
  remote: {
    status: "ok",
    dataset: {
      type: "url",
      url: "https://example.com/x.json",
      columns: [column("region", "string"), column("a", "string")],
    },
  },
} as unknown as ParsedDocument["datasets"];

const documentWith = (filters: Filter[]) => ({ datasets, filters }) as unknown as ParsedDocument;

const select = (bindings: [string, string][], options?: string[]): Filter => ({
  id: "f",
  type: "select",
  bindings: bindings.map(([dataset, field]) => ({ dataset, field })),
  ...(options !== undefined && { options }),
});

const resolved = (filter: Filter) => filtersWithOptions(documentWith([filter]))?.[0];

describe("choices derived from the bound inline datasets", () => {
  test("distinct values in first-appearance order across bindings; null and wrong types dropped", () => {
    const filter = select([
      ["sales", "region"],
      ["orders", "region"],
      ["more", "area"],
    ]);
    expect(resolved(filter)?.options).toEqual(["North", "South", "East"]);
  });
  test("`options: []` counts as absent", () => {
    expect(resolved(select([["more", "area"]], []))?.options).toEqual(["East", "South"]);
  });
  test("numbers become strings, and multi_select gets the same choices", () => {
    const filter: Filter = { ...select([["sales", "year"]]), type: "multi_select" };
    expect(resolved(filter)?.options).toEqual(["2026", "2025"]);
  });
  test("a ref or url binding gives no values", () => {
    const filter = select([
      ["orders", "region"],
      ["remote", "region"],
    ]);
    expect(resolved(filter)?.options).toEqual([]);
  });
});

describe("written options", () => {
  test("keep their order; a repeated one is used once", () => {
    const filter = select([["sales", "region"]], ["West", "North", "West"]);
    expect(resolved(filter)?.options).toEqual(["West", "North"]);
  });
  test("on number columns, numerically equal options are duplicates and the first wins", () => {
    for (const dataset of ["sales", "orders"]) {
      const filter = select([[dataset, "year"]], ["1", "1.0", "2", "20e-1"]);
      expect(resolved(filter)).toMatchObject({ options: ["1", "2"], numeric: true });
    }
  });
  test("as soon as a string column is bound, they are compared as text", () => {
    const text = resolved(select([["sales", "code"]], ["1", "1.0"]));
    expect(text?.options).toEqual(["1", "1.0"]);
    expect(text?.numeric).toBeUndefined();
    const mixed = select(
      [
        ["sales", "year"],
        ["sales", "code"],
      ],
      ["1", "1.0"],
    );
    expect(resolved(mixed)?.options).toEqual(["1", "1.0"]);
  });
});

describe("the helper", () => {
  test("is pure and memoized per document", () => {
    const filter = select([["more", "area"]]);
    const document = documentWith([filter]);
    const first = filtersWithOptions(document);
    expect(filtersWithOptions(document)).toBe(first);
    expect(filter.options).toBeUndefined();
    expect(document.filters[0]).toBe(filter);
  });
  test("leaves date_range and search filters as they are", () => {
    const search: Filter = { id: "q", type: "search", bindings: [] };
    const range: Filter = { id: "d", type: "date_range", bindings: [] };
    expect(filtersWithOptions(documentWith([search, range]))).toEqual([search, range]);
  });
  test("without a document there is nothing", () => {
    expect(filtersWithOptions(undefined)).toBeUndefined();
  });
});

describe("filters the bar shows", () => {
  test("also the ones whose bindings are all url datasets", () => {
    const url: Filter = { ...select([["remote", "a"]]), id: "url" };
    const mixed: Filter = {
      ...select([
        ["remote", "a"],
        ["more", "area"],
      ]),
      id: "mixed",
    };
    expect(barFilters(documentWith([url, mixed])).map((f) => f.id)).toEqual(["url", "mixed"]);
  });
});
