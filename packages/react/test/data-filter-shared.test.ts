// Blocks on one dataset share one resolved filter list and its key: a selection can hold thousands
// of values, and a document hundreds of blocks.
import { describe, expect, test } from "bun:test";
import type { Block } from "@8sk-tty/distill-schema";
import { filtersKey as plainKey } from "@8sk-tty/distill-schema/internal";
import { blockFilters, isDatasetFiltered } from "../src/data/filtered.ts";
import { filtersKey } from "../src/internal/contracts.ts";
import type { FilterState, ResolvedFilter } from "../src/types.ts";
import { filterDocument, state } from "./data-filter-helpers.ts";

const bind = (...datasets: string[]) => datasets.map((dataset) => ({ dataset, field: "name" }));
const document = filterDocument([
  { id: "a", type: "multi_select", options: ["1", "2"], bindings: bind("orders", "inl") },
  { id: "b", type: "select", options: ["1", "2"], bindings: bind("orders") },
]);
const table = (id: string, dataset = "orders") => ({ id, type: "table", dataset }) as Block;
const chart = (filter: string) =>
  ({ id: "c", type: "chart", dataset: "orders", props: { crossFilter: { filter } } }) as Block;

/** Filter values that count how often the value of `a` is read. */
function counted(value: string[]) {
  const count = { reads: 0 };
  const filters = {
    get a() {
      count.reads++;
      return value;
    },
    b: "1",
  } as FilterState;
  return { count, filters };
}

describe("shared filters", () => {
  test("blocks on one dataset get the same list, resolved once", () => {
    const { count, filters } = counted(["1"]);
    const source = { document, state: state(filters) };
    const first = blockFilters(table("t1"), source);
    const reads = count.reads;
    expect(first.map((f) => f.id)).toEqual(["a", "b"]);
    for (let i = 0; i < 20; i++) expect(blockFilters(table(`t${i}`), source)).toBe(first);
    expect(isDatasetFiltered("orders", source)).toBe(true);
    expect(count.reads).toBe(reads);
  });

  test("another state object with the same values shares it (slides build one per replica)", () => {
    const { filters } = counted(["1"]);
    const first = blockFilters(table("t"), { document, state: state(filters) });
    expect(blockFilters(table("t"), { document, state: state(filters) })).toBe(first);
  });

  test("a new selection, another document, dataset or excluded filter has its own", () => {
    const source = { document, state: state({ a: ["1"], b: "1" }) };
    const first = blockFilters(table("t"), source);
    const next = blockFilters(table("t"), { document, state: state({ a: ["2"], b: "1" }) });
    expect(next[0]?.conditions[0]?.value).toEqual(["2"]);
    expect(blockFilters(table("t"), { ...source, document: filterDocument([]) })).toEqual([]);
    expect(blockFilters(table("t", "inl"), source).map((f) => f.id)).toEqual(["a"]);
    expect(blockFilters(chart("a"), source).map((f) => f.id)).toEqual(["b"]);
    expect(blockFilters(chart("b"), source).map((f) => f.id)).toEqual(["a"]);
    expect(blockFilters(table("t"), source)).toBe(first);
  });

  test("a replica's filter comes last and does not reach the shared list", () => {
    const source = { document, state: state({ a: ["1"], b: "1" }) };
    const filter: ResolvedFilter = {
      id: "repeat:r",
      type: "select",
      conditions: [{ field: "name", op: "eq", value: "x" }],
    };
    const replica = { repeatId: "r", n: 1, value: "x", filter };
    expect(blockFilters(table("t"), source, replica).at(-1)).toBe(filter);
    expect(blockFilters(table("t"), source).map((f) => f.id)).toEqual(["a", "b"]);
  });

  test("no filter values at all: no filters", () => {
    expect(blockFilters(table("t"), { document, state: state(undefined as never) })).toEqual([]);
  });

  test("the key of a filter is worked out once, and is the schema package's", () => {
    let reads = 0;
    const filter = {
      id: "a",
      type: "multi_select",
      get conditions() {
        reads++;
        return [{ field: "name", op: "in", value: ["2", "1"] }];
      },
    } as ResolvedFilter;
    const other: ResolvedFilter = { id: "0", type: "search", conditions: [] };
    const key = filtersKey([filter, other]);
    expect(reads).toBe(1);
    expect(filtersKey([other, filter])).toBe(key);
    expect(filtersKey([filter])).not.toBe(key);
    expect(reads).toBe(1);
    expect(plainKey([filter, other])).toBe(key);
    expect(filtersKey([])).toBe("");
  });
});
