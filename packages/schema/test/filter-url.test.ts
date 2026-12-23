// Filters bound to a `url` dataset (m5.md 3.6): its rows are not in the document, so its columns are
// read like the ones of a ref dataset.
import { describe, expect, test } from "bun:test";
import { getInitialQueries, safeParseDocument, type FilterValue } from "../src/index.ts";
import { filtersWithOptions, resolveDatasetFilters } from "../src/internal.ts";

const columns = [
  { key: "status", label: "Status", type: "string" },
  { key: "amount", label: "Amount", type: "number" },
];
const datasets = {
  api: { type: "url", url: "https://example.com/a.json", columns },
  orders: { type: "ref", sourceKey: "orders", columns },
};

const select = (keys: string[], field: string, options: string[]) => ({
  id: "f",
  type: "select",
  label: "F",
  options,
  bindings: keys.map((key) => ({ dataset: key, field })),
});

const input = (filter: object) => ({
  version: "1",
  meta: { title: "t", locale: "en-US" },
  datasets,
  filters: [filter],
  root: {
    id: "root",
    type: "grid",
    children: ["orders", "api"].map((key) => ({ id: `t-${key}`, type: "table", dataset: key })),
  },
});

function parsed(filter: object) {
  const result = safeParseDocument(input(filter));
  if (!result.success) throw new Error("the document did not parse");
  return result.document;
}

const state = (value: FilterValue) => ({ switch: {}, sort: {}, filters: { f: value } });

describe("filter choices and conditions of a url dataset", () => {
  test("a select bound only to a number column of it is numeric", () => {
    const [filter] = filtersWithOptions(parsed(select(["api"], "amount", ["1", "1.0", "2"])))!;
    expect(filter).toMatchObject({ options: ["1", "2"], numeric: true });
  });

  test("its number column takes a value written another way", () => {
    const document = parsed(select(["api"], "amount", ["1", "2"]));
    const [resolved] = resolveDatasetFilters("api", { document, state: state("2.0") });
    expect(resolved?.conditions[0]).toMatchObject({ field: "amount" });
  });

  test("its columns are filtered", () => {
    const document = parsed(select(["api"], "status", ["open"]));
    const [resolved] = resolveDatasetFilters("api", { document, state: state("open") });
    expect(resolved?.conditions[0]).toMatchObject({ field: "status" });
  });

  test("a binding to a string column of it keeps the choices as written", () => {
    const filter = {
      ...select([], "amount", ["1", "1.0"]),
      bindings: [
        { dataset: "orders", field: "amount" },
        { dataset: "api", field: "status" },
      ],
    };
    expect(filtersWithOptions(parsed(filter))![0]).toMatchObject({ options: ["1", "1.0"] });
  });
});

describe("getInitialQueries with a url dataset", () => {
  test("asks for the ref dataset only, with its condition", () => {
    const out = getInitialQueries(input(select(["orders", "api"], "status", ["open"])), {
      mode: "dashboard",
      state: state("open"),
    });
    expect(out.map((q) => [q.datasetKey, q.filters?.[0]?.conditions[0]?.field])).toEqual([
      ["orders", "status"],
    ]);
  });
});
