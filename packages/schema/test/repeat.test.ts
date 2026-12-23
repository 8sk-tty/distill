// m6.md §3.2 / §6: which replicas a `repeat` has and what each one asks for. The Renderer, the slides
// planner, print and `getInitialQueries` all take both from the functions tested here.
import { describe, expect, test } from "bun:test";
import { getInitialQueries, safeParseDocument, type InitialQueryState } from "../src/index.ts";
import {
  blockFilters,
  expandRepeat,
  filtersWithOptions,
  isDatasetFiltered,
  replicaBlock,
  replicaRows,
  replicaState,
  type Dataset,
  type ParsedDocument,
  type RepeatBlock,
  type RepeatReplica,
} from "../src/internal.ts";

const columns = [
  { key: "name", type: "string" },
  { key: "qty", type: "number" },
  { key: "day", type: "date" },
  { key: "flag", type: "boolean" },
] as const;

const inline = (rows: unknown[] = []) => ({ type: "inline", columns, rows });
const ref = { type: "ref", sourceKey: "orders", columns };
const url = { type: "url", url: "https://example.com/rows.json", columns };

const table = (props: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({
  id: "t",
  type: "table",
  props,
  ...extra,
});

const repeat = (
  props: Record<string, unknown> = {},
  extra: Record<string, unknown> = {},
): Record<string, unknown> => ({
  id: "r",
  type: "repeat",
  dataset: "d",
  props: { by: "name", template: table(), ...props },
  ...extra,
});

const doc = (dataset: unknown, children: unknown[], extra: Record<string, unknown> = {}) => ({
  version: "1",
  meta: { title: "t", locale: "en-US", timezone: "Asia/Tokyo" },
  datasets: { d: dataset },
  root: { id: "root", type: "grid", children },
  ...extra,
});

/** The parsed repeat of a one-repeat document, with its dataset. */
function parsed(dataset: unknown, block: Record<string, unknown>, extra = {}) {
  const result = safeParseDocument(doc(dataset, [block], extra));
  if (!result.success) throw new Error("the document does not parse");
  const { root, datasets } = result.document;
  const node = root.status === "ok" ? root.children[0] : undefined;
  const entry = datasets.d;
  if (node?.status !== "ok" || node.block.type !== "repeat" || entry?.status !== "ok")
    throw new Error(`the repeat does not parse: ${JSON.stringify(result.diagnostics)}`);
  return {
    document: result.document as ParsedDocument,
    block: node.block as RepeatBlock,
    dataset: entry.dataset as Dataset,
  };
}

function expand(
  dataset: unknown,
  block: Record<string, unknown>,
  rows?: Record<string, unknown>[],
) {
  const made = parsed(dataset, block);
  return expandRepeat(made.block, made.dataset, rows);
}

function replicasOf(expansion: ReturnType<typeof expandRepeat>): RepeatReplica[] {
  if (expansion === "pending") throw new Error("pending");
  return expansion.replicas;
}

const valuesOf = (expansion: ReturnType<typeof expandRepeat>) =>
  replicasOf(expansion).map((r) => r.value);

const rows = [
  { name: "b", qty: 3, day: "2026-01-02", flag: true },
  { name: null, qty: null, day: null, flag: null },
  { name: "a", qty: 1, day: "2026-01-01", flag: false },
  { name: "b", qty: 3, day: "2026-01-02", flag: true },
  { name: "c", qty: 2, day: "2026-01-03", flag: true },
];

describe("expandRepeat: the value list", () => {
  test("first appearance order, without duplicates or nulls", () => {
    expect(expand(inline(rows), repeat())).toEqual({
      replicas: [
        { repeatId: "r", n: 1, value: "b" },
        { repeatId: "r", n: 2, value: "a" },
        { repeatId: "r", n: 3, value: "c" },
      ],
      omitted: 0,
    });
  });

  test("values keep the type of the column", () => {
    expect(valuesOf(expand(inline(rows), repeat({ by: "qty" })))).toEqual([3, 1, 2]);
    expect(valuesOf(expand(inline(rows), repeat({ by: "day" })))).toEqual([
      "2026-01-02",
      "2026-01-01",
      "2026-01-03",
    ]);
    expect(valuesOf(expand(inline(rows), repeat({ by: "flag" })))).toEqual([true, false]);
  });

  test("a cell that does not fit its column is missing, as when it is drawn", () => {
    const made = parsed(inline([]), repeat({ by: "qty" }));
    const given = [{ qty: "3" }, { qty: Number.NaN }, {}, { qty: 2 }];
    expect(valuesOf(expandRepeat(made.block, made.dataset, given))).toEqual([2]);
  });

  test("a column named like an Object member is read from own properties only", () => {
    const dataset = { type: "inline", columns: [{ key: "toString", type: "string" }], rows: [] };
    const made = parsed(dataset, repeat({ by: "toString" }));
    expect(valuesOf(expandRepeat(made.block, made.dataset, [{}, { toString: "x" }]))).toEqual([
      "x",
    ]);
  });

  test("`values` are used as written, with a value no row has", () => {
    expect(valuesOf(expand(inline(rows), repeat({ values: ["z", "a"] })))).toEqual(["z", "a"]);
  });

  test("boolean `by` with `values`", () => {
    const block = repeat({ by: "flag", values: [false, true] });
    expect(valuesOf(expand(inline(rows), block))).toEqual([false, true]);
  });

  test.each([
    [2, ["b", "a"], 1],
    [3, ["b", "a", "c"], 0],
    [4, ["b", "a", "c"], 0],
  ])("max %i of 3 values", (max, values, omitted) => {
    const expansion = expand(inline(rows), repeat({ max }));
    expect(valuesOf(expansion)).toEqual(values);
    expect(expansion).toMatchObject({ omitted });
  });

  test("max applies to `values` too, and is 24 by default", () => {
    expect(expand(ref, repeat({ values: ["a", "b"], max: 1 }))).toMatchObject({ omitted: 1 });
    const many = Array.from({ length: 30 }, (_, i) => ({ qty: i }));
    const expansion = expand(inline(many), repeat({ by: "qty" }));
    expect(replicasOf(expansion)).toHaveLength(24);
    expect(expansion).toMatchObject({ omitted: 6 });
  });

  test("a url dataset without `values` is pending until its rows arrive", () => {
    expect(expand(url, repeat())).toBe("pending");
    expect(expand(url, repeat(), [])).toEqual({ replicas: [], omitted: 0 });
    expect(valuesOf(expand(url, repeat(), rows))).toEqual(["b", "a", "c"]);
  });

  test("`values` need no rows", () => {
    expect(valuesOf(expand(url, repeat({ values: ["a"] })))).toEqual(["a"]);
  });
});

describe("replicaRows", () => {
  test("rows match with ===", () => {
    const given = [{ qty: 3 }, { qty: "3" }, { qty: null }, {}];
    expect(replicaRows(given, "qty", 3)).toEqual([{ qty: 3 }]);
    expect(replicaRows(given, "qty", "3")).toEqual([{ qty: "3" }]);
  });

  test("own properties only", () => {
    const inherited = Object.create({ name: "a" }) as Record<string, unknown>;
    expect(replicaRows([inherited], "name", "a")).toEqual([]);
  });
});

describe("the filter of a replica", () => {
  test.each([
    ["qty", 3],
    ["name", "3"],
    ["day", "2026-01-01"],
  ])("ref: %s keeps the typed value %j", (by, value) => {
    const [replica] = replicasOf(expand(ref, repeat({ by, values: [value] })));
    expect(replica?.filter).toEqual({
      id: "repeat:r",
      type: "select",
      conditions: [{ field: by, op: "eq", value }],
    });
  });

  test("inline and url replicas carry none", () => {
    for (const dataset of [inline(rows), url]) {
      const replicas = replicasOf(expand(dataset, repeat({ values: ["a"] })));
      expect(replicas.map((r) => "filter" in r)).toEqual([false]);
    }
  });

  const documentFilter = {
    filters: [
      { id: "f", type: "select", options: ["x"], bindings: [{ dataset: "d", field: "name" }] },
    ],
  };

  test("blockFilters puts it after the document filters", () => {
    const made = parsed(ref, repeat({ values: ["a"] }), documentFilter);
    const [replica] = replicasOf(expandRepeat(made.block, made.dataset));
    const source = { document: made.document, state: { filters: { f: "x" } } };
    const drawn = replicaBlock(made.block);
    expect(blockFilters(drawn, source).map((f) => f.id)).toEqual(["f"]);
    expect(blockFilters(drawn, source, replica).map((f) => f.id)).toEqual(["f", "repeat:r"]);
  });

  test("a chart template's cross-filter source is the whole repeat", () => {
    const chart = {
      id: "c",
      type: "chart",
      props: {
        chartType: "bar",
        x: "name",
        series: [{ field: "qty" }],
        crossFilter: { filter: "f" },
      },
    };
    const made = parsed(inline(rows), repeat({ by: "day", template: chart }), documentFilter);
    const source = { document: made.document, state: { filters: { f: "x" } } };
    expect(made.block.props.template.type).toBe("chart");
    for (const replica of replicasOf(expandRepeat(made.block, made.dataset))) {
      expect(blockFilters(replicaBlock(made.block), source, replica)).toEqual([]);
    }
    // Another block on the dataset is still filtered by it.
    const other = { id: "o", type: "table", dataset: "d" } as const;
    expect(blockFilters(other, source)).toHaveLength(1);
  });

  test("a replica counts as filtered, for totals", () => {
    const made = parsed(inline(rows), repeat());
    const [replica] = replicasOf(expandRepeat(made.block, made.dataset));
    const source = { document: made.document, state: {} };
    expect(isDatasetFiltered("d", source)).toBe(false);
    expect(isDatasetFiltered("d", source, replica)).toBe(true);
  });
});

describe("replicaBlock", () => {
  test("the template on the dataset of its repeat", () => {
    const made = parsed(inline(rows), repeat({ template: table({ caption: "c" }) }));
    expect(replicaBlock(made.block)).toMatchObject({ type: "table", dataset: "d" });
    expect(made.block.props.template).not.toHaveProperty("dataset");
  });
});

describe("replicaState", () => {
  const sort = [{ field: "qty", dir: "desc" }];

  test("the entry of the repeat id and n", () => {
    expect(replicaState({ r: { "2": { sort } } }, { repeatId: "r", n: 2 })).toEqual({ sort });
    expect(replicaState({ r: { "2": { sort } } }, { repeatId: "r", n: 1 })).toBeUndefined();
    expect(replicaState({ r: { "2": { sort } } }, { repeatId: "q", n: 2 })).toBeUndefined();
    expect(replicaState(undefined, { repeatId: "r", n: 1 })).toBeUndefined();
  });

  test("ids `__proto__` and `r#1`", () => {
    const state = JSON.parse('{"__proto__":{"1":{"a":1}},"r#1":{"2":{"a":2}}}') as Record<
      string,
      Record<string, { a: number }>
    >;
    expect(replicaState(state, { repeatId: "__proto__", n: 1 })).toEqual({ a: 1 });
    expect(replicaState(state, { repeatId: "r#1", n: 2 })).toEqual({ a: 2 });
    expect(replicaState(state, { repeatId: "r", n: 1 })).toBeUndefined();
  });

  test("own properties only", () => {
    expect(replicaState({}, { repeatId: "__proto__", n: 1 })).toBeUndefined();
    expect(replicaState({}, { repeatId: "constructor", n: 1 })).toBeUndefined();
    const inherited = Object.create({ "1": { a: 1 } }) as Record<string, { a: number }>;
    expect(replicaState({ r: inherited }, { repeatId: "r", n: 1 })).toBeUndefined();
  });

  test("what a host got wrong is not given, and nothing throws", () => {
    const address = { repeatId: "r", n: 1 };
    const throwing = {
      get r(): never {
        throw new Error("boom");
      },
    };
    for (const state of [1, null, [], { r: 1 }, { r: { "1": 1 } }, { r: { "1": [] } }, throwing])
      expect(replicaState(state as never, address)).toBeUndefined();
  });
});

describe("getInitialQueries: repeat", () => {
  const block = (props: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
    repeat({ values: ["a", "b"], ...props }, extra);
  const queries = (
    children: unknown[],
    state?: InitialQueryState,
    extra: Record<string, unknown> = {},
    mode: "dashboard" | "report" | "slides" = "dashboard",
  ) => getInitialQueries(doc(ref, children, extra), { mode, ...(state && { state }) });

  const repeatFilter = (value: unknown, id = "r") => ({
    id: `repeat:${id}`,
    type: "select",
    conditions: [{ field: "name", op: "eq", value }],
  });

  test("one query per replica", () => {
    const base = {
      datasetKey: "d",
      sourceKey: "orders",
      page: 0,
      pageSize: 100,
      purpose: "screen",
    };
    expect(queries([block()])).toEqual([
      { ...base, filters: [repeatFilter("a")] },
      { ...base, filters: [repeatFilter("b")] },
    ] as never);
  });

  test("replicas beyond max ask for nothing", () => {
    expect(queries([block({ max: 1 })])).toHaveLength(1);
  });

  test.each([
    ["qty", 3],
    ["name", "3"],
    ["day", "2026-01-01"],
  ])("the value of a %s column is %j in the query", (by, value) => {
    const [query] = queries([block({ by, values: [value] })]);
    expect(query?.filters?.[0]?.conditions).toEqual([{ field: by, op: "eq", value }]);
  });

  test("document filters apply to every replica", () => {
    const filters = [
      { id: "f", type: "search", bindings: [{ dataset: "d", field: "name" }], defaultValue: "x" },
    ];
    expect(
      queries([block()], undefined, { filters }).map((q) => q.filters?.map((f) => f.id)),
    ).toEqual([
      ["f", "repeat:r"],
      ["f", "repeat:r"],
    ]);
  });

  test("each replica takes its own sort, else the template's", () => {
    const template = table({ defaultSort: [{ field: "qty", dir: "asc" }] });
    const out = queries([block({ template })], {
      repeat: { r: { "2": { sort: [{ field: "day", dir: "desc" }] }, "3": { sort: [] } } },
      sort: { r: [{ field: "name", dir: "desc" }], t: [{ field: "name", dir: "desc" }] },
    });
    expect(out.map((q) => q.sort)).toEqual([
      [{ field: "qty", dir: "asc" }],
      [{ field: "day", dir: "desc" }],
    ]);
  });

  test("the group column of the template comes first", () => {
    const template = table({ groupBy: { field: "flag" } });
    const [query] = queries([block({ template, values: ["a"] })]);
    expect(query?.sort).toEqual([{ field: "flag", dir: "asc" }]);
  });

  test("slides ask for the same page size as a normal table", () => {
    const print = { maxRows: 40 };
    const template = table({}, { print });
    const normal = { ...table({}, { print }), id: "n", dataset: "d" };
    for (const mode of ["dashboard", "report", "slides"] as const) {
      const out = queries([block({ template }), normal], undefined, {}, mode);
      expect(out.map((q) => q.pageSize)).toEqual(Array(3).fill(mode === "slides" ? 40 : 100));
    }
  });

  test("ids `__proto__` and `r#1` keep their own state", () => {
    const state = {
      repeat: JSON.parse(
        '{"__proto__":{"1":{"sort":[{"field":"qty","dir":"asc"}]}},"r#1":{"1":{"sort":[{"field":"day","dir":"desc"}]}}}',
      ) as NonNullable<InitialQueryState["repeat"]>,
    };
    const out = queries(
      [block({ values: ["a"] }, { id: "__proto__" }), block({ values: ["a"] }, { id: "r#1" })],
      state,
    );
    expect(out.map((q) => [q.filters?.[0]?.id, q.sort])).toEqual([
      ["repeat:__proto__", [{ field: "qty", dir: "asc" }]],
      ["repeat:r#1", [{ field: "day", dir: "desc" }]],
    ]);
  });

  test("two repeats on one dataset ask separately", () => {
    const out = queries([block({}, { id: "x" }), block({}, { id: "y" })]);
    expect(out.map((q) => q.filters?.[0]?.id)).toEqual([
      "repeat:x",
      "repeat:x",
      "repeat:y",
      "repeat:y",
    ]);
  });

  test("a repeat hidden by `when` asks for nothing", () => {
    const filters = [{ id: "f", type: "select", options: ["x"], bindings: [] }];
    const hidden = block({}, { when: [{ filter: "f", op: "set" }] });
    expect(queries([hidden], undefined, { filters })).toEqual([]);
    expect(queries([hidden], { filters: { f: "x" } }, { filters })).toHaveLength(2);
  });

  test("a repeat over an inline dataset asks for nothing", () => {
    expect(getInitialQueries(doc(inline(rows), [repeat()]), { mode: "dashboard" })).toEqual([]);
  });

  test("`repeat:` filters are not filters of the document: no choices, no state", () => {
    const made = parsed(ref, block());
    expect(filtersWithOptions(made.document)).toEqual([]);
    const out = queries([block()], { filters: { "repeat:r": "zzz" } });
    expect(out.map((q) => q.filters)).toEqual([[repeatFilter("a")], [repeatFilter("b")]] as never);
  });

  test("a `state.repeat` that is not an object is not given", () => {
    for (const bad of [null, 1, [], "x"])
      expect(queries([block()], { repeat: bad } as never)).toHaveLength(2);
  });
});
