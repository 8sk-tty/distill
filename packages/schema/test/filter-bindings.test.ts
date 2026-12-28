// The work of filters stays proportional to the document, however often a column is bound and
// however many blocks share a filter. The time bounds are far above the measured times.
import { describe, expect, test } from "bun:test";
import { filtersWithOptions } from "../src/filter-choices.ts";
import { resolveDatasetFilters } from "../src/filter-resolve.ts";
import {
  getInitialQueries,
  type ParsedDocument,
  safeParseDocument,
} from "../src/index.ts";

type Json = any; // oxlint-disable-line typescript/no-explicit-any -- documents are edited freely here

const range = <T>(n: number, of: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => of(i));
const values = range(1_000, (i) => `v${i}`);

const columns = [
  { key: "s", type: "string" },
  { key: "d", type: "datetime" },
];
const doc = (filters: Json[], children: Json[] = [], datasets?: Json): Json => ({
  version: "1",
  meta: { title: "t" },
  datasets: datasets ?? { d: { type: "ref", sourceKey: "a", columns } },
  filters,
  root: { id: "root", type: "grid", children },
});
const binding = { dataset: "d", field: "s" };
const multi = (id: string, extra: Json = {}): Json => ({
  id,
  label: id,
  type: "multi_select",
  options: values,
  defaultValue: values,
  bindings: [binding],
  ...extra,
});

function parsed(input: unknown): ParsedDocument {
  const r = safeParseDocument(input);
  if (!r.success) throw new Error("not parsed");
  return r.document;
}

/** A parsed document whose first filter binds the same columns `times` over (not the parser's work). */
function bound(times: number, filter: Json, datasets?: Json): ParsedDocument {
  const document = parsed(doc([filter], [], datasets));
  const target = document.filters[0] as Json;
  target.bindings = range(times, () => target.bindings).flat();
  return document;
}

describe("a column bound many times", () => {
  test("gives one condition", () => {
    const document = bound(3, multi("m", { bindings: [binding, { dataset: "d", field: "d" }] }));
    const [resolved] = resolveDatasetFilters("d", {
      document,
      state: { filters: { m: ["v1"] } },
    });
    expect(resolved?.conditions).toEqual([{ field: "s", op: "in", value: ["v1"] }]);
  });

  test("is resolved once", () => {
    const document = bound(100_000, multi("m"));
    const start = performance.now();
    const resolved = resolveDatasetFilters("d", { document, state: { filters: { m: values } } });
    expect(resolved[0]?.conditions).toHaveLength(1);
    expect(performance.now() - start).toBeLessThan(2_000);
  });

  test("is read once for the choices", () => {
    const rows = values.map((s) => ({ s }));
    const datasets = { d: { type: "inline", columns: columns.slice(0, 1), rows } };
    const filter = { id: "m", label: "m", type: "multi_select", bindings: [binding] };
    const document = bound(200_000, filter, datasets);
    const start = performance.now();
    expect(filtersWithOptions(document)?.[0]?.options).toEqual(values);
    expect(performance.now() - start).toBeLessThan(3_000);
  });
});

test("the options of a filter are checked once, not once per bound column", () => {
  const numbers = range(200, (i) => ({ key: `n${i}`, type: "number" }));
  const names = range(100, (i) => `d${i}`);
  const datasets = Object.fromEntries(
    names.map((name) => [name, { type: "inline", columns: numbers, rows: [] }]),
  );
  const filter = {
    id: "f",
    label: "f",
    type: "select",
    options: range(100_000, String),
    bindings: names.flatMap((dataset) => numbers.map((c) => ({ dataset, field: c.key }))),
  };
  const start = performance.now();
  const r = safeParseDocument(doc([filter], [], datasets));
  expect(r.diagnostics.map((d) => d.code)).toContain("filter_options_limit_exceeded");
  expect(performance.now() - start).toBeLessThan(15_000);
});

test("the blocks of a dataset share one resolution of its filters", () => {
  const filters = range(50, (i) => multi(`m${i}`));
  const tables = range(1_900, (i) => ({
    id: `t${i}`,
    type: "table",
    dataset: "d",
    props: {},
  }));
  const start = performance.now();
  const queries = getInitialQueries(doc(filters, tables), { mode: "report" });
  expect(performance.now() - start).toBeLessThan(5_000);
  expect(queries).toHaveLength(1);
  expect(queries[0]?.filters?.map((f) => f.id)).toEqual(filters.map((f) => f.id));
});
