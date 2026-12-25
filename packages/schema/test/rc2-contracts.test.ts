// m10-rc2.md §3.1 / §3.3: the document side of `paging: "none"` (a ref dataset that is delivered whole)
// and of `sortable`. Every place of the schema package that treats a url dataset differently from a ref
// one is checked here to treat `"none"` like url, and the paged kinds as before.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { datasetSchema } from "../src/dataset.ts";
import { checkClaims, getInitialQueries, safeParseDocument } from "../src/index.ts";
import {
  expandRepeat,
  holdsAllRows,
  type Dataset,
  type ParsedDocument,
  type RepeatBlock,
} from "../src/internal.ts";

const columns = [
  { key: "name", type: "string" },
  { key: "qty", type: "number" },
  { key: "flag", type: "boolean" },
];
const inline = { type: "inline", columns, rows: [] };
const url = { type: "url", url: "https://example.com/rows.json", columns };
const ref = { type: "ref", sourceKey: "orders", columns };
const none = { ...ref, paging: "none" };
const paged = [
  ["omitted", ref],
  ["page", { ...ref, paging: "page" }],
  ["cursor", { ...ref, paging: "cursor" }],
] as const;

const doc = (dataset: unknown, children: unknown[], extra: Record<string, unknown> = {}) => ({
  version: "1",
  meta: { title: "t", locale: "en-US", timezone: "Asia/Tokyo" },
  datasets: { d: dataset },
  root: { id: "root", type: "grid", children },
  ...extra,
});

function parse(dataset: unknown, children: unknown[], extra: Record<string, unknown> = {}) {
  const result = safeParseDocument(doc(dataset, children, extra));
  if (!result.success) throw new Error("the document does not parse");
  return result;
}
const codes = (result: ReturnType<typeof parse>) => result.diagnostics.map((d) => d.code);

const chart = {
  id: "c",
  type: "chart",
  dataset: "d",
  props: { chartType: "bar", x: "name", series: [{ field: "qty" }] },
};
const chartTemplate = { id: "one", type: "chart", props: chart.props };
const table = { id: "t", type: "table", dataset: "d" };
const repeat = (props: Record<string, unknown>) => ({
  id: "r",
  type: "repeat",
  dataset: "d",
  props: { by: "name", template: { id: "one", type: "table" }, ...props },
});

describe("the schema of the dataset", () => {
  test('a ref dataset accepts paging "none"', () => {
    expect(datasetSchema.safeParse(none).success).toBe(true);
    expect(datasetSchema.safeParse({ ...ref, paging: "all" }).success).toBe(false);
  });

  test.each([
    ["inline", inline],
    ["ref", ref],
    ["url", url],
  ])("a column of a %s dataset accepts a boolean sortable, and keeps it", (_, dataset) => {
    const withSortable = { ...dataset, columns: [{ ...columns[0], sortable: false }] };
    expect(datasetSchema.safeParse(withSortable)).toMatchObject({
      success: true,
      data: { columns: [{ sortable: false }] },
    });
    const wrong = { ...dataset, columns: [{ ...columns[0], sortable: "no" }] };
    expect(datasetSchema.safeParse(wrong).success).toBe(false);
  });

  test.each(["dataset-ref-paging-none", "column-sortable"])(
    "the fixture %s is read without a diagnostic",
    (name) => {
      const path = join(import.meta.dir, "fixtures/valid", `${name}.json`);
      const result = safeParseDocument(JSON.parse(readFileSync(path, "utf8")), { strict: true });
      expect(result).toMatchObject({ success: true, diagnostics: [] });
    },
  );
});

describe("holdsAllRows", () => {
  test.each([
    ["inline", inline, true],
    ["url", url, true],
    ["none", none, true],
    ...paged.map(([name, dataset]) => [name, dataset, false] as const),
  ] as const)("%s", (_, dataset, expected) => {
    expect(holdsAllRows(dataset as unknown as Dataset)).toBe(expected);
  });
});

describe("a chart", () => {
  test('draws from a "none" dataset, as from a url one', () => {
    expect(codes(parse(none, [chart]))).toEqual(codes(parse(url, [chart])));
    expect(codes(parse(none, [chart]))).toEqual([]);
  });

  test.each(paged)("is refused a paged ref dataset (paging %s)", (_, dataset) => {
    expect(codes(parse(dataset, [chart]))).toEqual(["chart_ref_dataset"]);
  });
});

describe("a repeat", () => {
  test.each([
    ["no values", repeat({})],
    ["a chart template", repeat({ template: chartTemplate })],
    ["a boolean by", repeat({ by: "flag" })],
  ])('%s is fine on "none", as on url', (_, block) => {
    expect(codes(parse(none, [block]))).toEqual([]);
    expect(codes(parse(url, [block]))).toEqual([]);
  });

  test.each(paged)("keeps the rules of a paged ref dataset (paging %s)", (_, dataset) => {
    for (const block of [
      repeat({}),
      repeat({ values: ["a"], template: chartTemplate }),
      repeat({ by: "flag", values: [true] }),
    ])
      expect(codes(parse(dataset, [block]))).toEqual(["repeat_invalid"]);
  });

  const expand = (dataset: unknown, props = {}, rows?: Record<string, unknown>[]) =>
    expandRepeat(repeat(props) as unknown as RepeatBlock, dataset as Dataset, rows);
  const rows = [{ name: "a" }, { name: "b" }, { name: "a" }];

  test('"none" without values waits for the rows, then reads them as url does', () => {
    expect(expand(none)).toBe("pending");
    expect(expand(none, {}, rows)).toEqual(expand(url, {}, rows));
  });

  test('"none" with values adds no filter to the replicas, as url', () => {
    expect(expand(none, { values: ["a"] })).toEqual(expand(url, { values: ["a"] }));
  });

  test.each(paged)("a paged ref replica asks with a filter (paging %s)", (_, dataset) => {
    expect(expand(dataset, { values: ["a"] })).toMatchObject({
      replicas: [{ filter: { conditions: [{ field: "name", op: "eq", value: "a" }] } }],
    });
  });
});

describe("claims", () => {
  const insight = {
    id: "i",
    type: "insight",
    props: {
      summary: "s",
      claims: [{ dataset: "d", field: "qty", where: { name: "a" }, value: 1 }],
    },
  };
  const rows = { d: [{ name: "a", qty: 2 }] };
  const check = (dataset: unknown, given?: typeof rows) => {
    const result = parse(dataset, [insight]);
    return checkClaims(result.document as ParsedDocument, given).map((d) => d.code);
  };

  test('a "none" dataset is compared with the rows that arrived, as a url one', () => {
    expect(check(none)).toEqual(check(url));
    expect(check(none)).toEqual([]);
    expect(check(none, rows)).toEqual(check(url, rows));
    expect(check(none, rows)).toEqual(["claim_mismatch"]);
  });

  test.each(paged)("a paged ref dataset is not compared (paging %s)", (_, dataset) => {
    expect(check(dataset, rows)).toEqual(["claim_unverifiable"]);
  });
});

describe("getInitialQueries", () => {
  const ask = (dataset: unknown) =>
    getInitialQueries(doc(dataset, [table, repeat({ values: ["a"] })]), { mode: "dashboard" });

  test('asks nothing of a "none" dataset, as of a url one', () => {
    expect(ask(none)).toEqual(ask(url));
    expect(ask(none)).toEqual([]);
  });

  test("still asks the pages of a page-numbered dataset, and nothing by cursor", () => {
    expect(ask(ref)).toHaveLength(2);
    expect(ask({ ...ref, paging: "page" })).toEqual(ask(ref));
    expect(ask({ ...ref, paging: "cursor" })).toEqual([]);
  });
});

describe("a filter without options", () => {
  const filters = [
    { id: "f", type: "select", label: "Name", bindings: [{ dataset: "d", field: "name" }] },
  ];

  test.each([["none", none], ["url", url], ...paged] as const)(
    "cannot be bound only to a %s dataset",
    (_, dataset) => {
      expect(codes(parse(dataset, [table], { filters }))).toContain("filter_binding_invalid");
    },
  );
});

describe("an invalid sortable", () => {
  const withSortable = (dataset: object, sortable: unknown) => ({
    ...dataset,
    columns: [{ ...columns[0], sortable }, ...columns.slice(1)],
  });

  test.each([
    ["inline", inline, "false"],
    ["url", url, null],
    ["ref", ref, 0],
  ] as const)("is dropped from a column of a %s dataset, which stays usable", (_, dataset, bad) => {
    const result = parse(withSortable(dataset, bad), [table]);
    expect(codes(result)).toEqual(["field_dropped"]);
    expect(result.document?.datasets.d).toMatchObject({ status: "ok", dataset: { columns } });
  });
});
