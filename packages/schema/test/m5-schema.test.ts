import { describe, expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import {
  documentSchema,
  safeParseDocument,
  toJSONSchema,
  type BlockNode,
  type Diagnostic,
  type InitialQuery,
  type InitialQueryState,
  type ResolvedFilter,
} from "../src/index.ts";

// M5 schema additions (m5.md §3.1, §3.2, §3.6 and §6; ADR 0002 D-8): `chart.props.crossFilter`,
// `BlockBase.when`, the `url` dataset and its filter bindings.
const zod = documentSchema();
const validate = new Ajv2020({ allErrors: true, validateFormats: false }).compile(toJSONSchema());

/** Zod (strict) and Ajv must give the same answer on the structure of the document. */
function verdict(input: unknown): boolean {
  const z = zod.safeParse(input).success;
  const a = validate(input) as boolean;
  expect({ zod: z, ajv: a }).toEqual({ zod: z, ajv: z });
  return z;
}

const COLUMNS = [
  { key: "region", type: "string" },
  { key: "sales", type: "number" },
  { key: "day", type: "date" },
];
const INLINE = { type: "inline", columns: COLUMNS, rows: [{ region: "east", sales: 1 }] };
const URL_DS = { type: "url", url: "https://example.com/data.json", columns: COLUMNS };

const FILTERS = [
  { id: "region", type: "multi_select", bindings: [{ dataset: "d", field: "region" }] },
  { id: "one", type: "select", bindings: [{ dataset: "d", field: "region" }] },
  { id: "period", type: "date_range", bindings: [{ dataset: "d", field: "day" }] },
  { id: "q", type: "search", bindings: [{ dataset: "d", field: "region" }] },
  { id: "loose", type: "select", options: ["east"], bindings: [] },
];

function doc(children: object[], extra: object = {}) {
  return {
    version: "1",
    meta: { title: "t" },
    datasets: { d: INLINE },
    filters: FILTERS,
    ...extra,
    root: { id: "root", type: "grid", children },
  };
}

const chart = (props: object = {}, rest: object = {}) => ({
  id: "c",
  type: "chart",
  dataset: "d",
  props: { chartType: "bar", x: "region", series: [{ field: "sales" }], ...props },
  ...rest,
});
const note = (rest: object = {}) => ({
  id: "m",
  type: "markdown",
  props: { content: "x" },
  ...rest,
});

const parse = (input: unknown, strict = false) => safeParseDocument(input, { strict });
type Result = ReturnType<typeof parse>;
const codesOf = (r: Result) => r.diagnostics.map((d) => d.code).sort();
const walk = (n: BlockNode, out: BlockNode[] = []): BlockNode[] => {
  out.push(n);
  if (n.status === "ok") for (const c of n.children) walk(c, out);
  return out;
};
function blockOf(r: Result, id: string): Record<string, unknown> {
  if (!r.success) throw new Error("fatal");
  const node = walk(r.document.root).find((n) => n.status === "ok" && n.block.id === id);
  if (node?.status !== "ok") throw new Error(`block ${id} is not ok`);
  return node.block as unknown as Record<string, unknown>;
}
const propsOf = (r: Result, id: string) => blockOf(r, id).props as Record<string, unknown>;

/** A semantic problem: a warning in tolerant mode, an error in strict mode; the structure is valid. */
function expectSemantic(input: unknown, code: Diagnostic["code"]) {
  expect(verdict(input)).toBe(true);
  for (const strict of [false, true]) {
    const r = parse(input, strict);
    expect(r.diagnostics.map((d) => [d.code, d.severity, d.category])).toEqual([
      [code, strict ? "error" : "warning", "semantic"],
    ]);
  }
}

describe("chart.props.crossFilter", () => {
  test.each([
    ["a multi_select filter, field defaulting to x", { filter: "region" }],
    ["a select filter with a field", { filter: "one", field: "region" }],
  ])("accepts %s", (_name, crossFilter) => {
    const input = doc([chart({ crossFilter })]);
    expect(verdict(input)).toBe(true);
    const r = parse(input, true);
    expect(r.diagnostics).toEqual([]);
    expect(propsOf(r, "c").crossFilter).toEqual(crossFilter);
  });

  test("the filter may be bound to a dataset the chart does not read", () => {
    const input = doc([chart({ crossFilter: { filter: "other" } })], {
      datasets: { d: INLINE, e: INLINE },
      filters: [
        { id: "other", type: "multi_select", bindings: [{ dataset: "e", field: "region" }] },
      ],
    });
    expect(parse(input, true).diagnostics).toEqual([]);
  });

  test.each([
    ["a filter that does not exist", { filter: "nope" }],
    ["a date_range filter", { filter: "period" }],
    ["a search filter", { filter: "q" }],
    ["a filter bound to no dataset", { filter: "loose" }],
    ["a field that is not a column", { filter: "region", field: "nope" }],
  ])("%s gives cross_filter_invalid and drops only crossFilter", (_name, crossFilter) => {
    const input = doc([chart({ crossFilter })]);
    expectSemantic(input, "cross_filter_invalid");
    const r = parse(input);
    expect(propsOf(r, "c")).not.toHaveProperty("crossFilter");
    expect(r.diagnostics[0]).toMatchObject({
      path: ["root", "children", 0, "props", "crossFilter"],
      blockId: "c",
    });
  });

  test("a transform pick that leaves out the crossFilter field drops the pick", () => {
    const input = doc([
      chart(
        { crossFilter: { filter: "region", field: "day" } },
        { transform: { pick: ["region", "sales"] } },
      ),
    ]);
    const r = parse(input);
    expect(codesOf(r)).toEqual(["transform_invalid"]);
    expect(blockOf(r, "c")).not.toHaveProperty("transform");
  });

  test.each([
    ["that is not an object", "region"],
    ["without a filter", {}],
    ["with an empty field", { filter: "region", field: "" }],
  ])("a crossFilter %s is dropped and the chart stays", (_name, crossFilter) => {
    const input = doc([chart({ crossFilter })]);
    expect(verdict(input)).toBe(false);
    const r = parse(input);
    expect(codesOf(r)).toEqual(["field_dropped"]);
    expect(propsOf(r, "c")).not.toHaveProperty("crossFilter");
  });

  test("an unknown key inside crossFilter is ignored, and an error in strict mode", () => {
    const input = doc([chart({ crossFilter: { filter: "region", extra: 1 } })]);
    expect(verdict(input)).toBe(false);
    expect(codesOf(parse(input))).toEqual(["unknown_key"]);
    expect(parse(input, true).diagnostics.map((d) => d.severity)).toContain("error");
  });
});

describe("BlockBase.when", () => {
  test.each([
    ["set", [{ filter: "period", op: "set" }]],
    ["unset", [{ filter: "q", op: "unset" }]],
    ["eq", [{ filter: "one", op: "eq", value: "east" }]],
    ["in", [{ filter: "region", op: "in", value: ["east", "west"] }]],
    ["in with 50 values", [{ filter: "region", op: "in", value: Array(50).fill("a") }]],
    ["8 conditions", Array.from({ length: 8 }, () => ({ filter: "region", op: "set" }))],
  ])("accepts %s", (_name, when) => {
    const input = doc([note({ when })]);
    expect(verdict(input)).toBe(true);
    const r = parse(input, true);
    expect(r.diagnostics).toEqual([]);
    expect(blockOf(r, "m").when).toEqual(when);
  });

  test("is accepted on a container", () => {
    const input = doc([
      { id: "s", type: "section", when: [{ filter: "q", op: "set" }], children: [note()] },
    ]);
    expect(parse(input, true).diagnostics).toEqual([]);
    expect(blockOf(parse(input), "s").when).toBeDefined();
  });

  test.each([
    ["an empty array", []],
    ["9 conditions", Array.from({ length: 9 }, () => ({ filter: "region", op: "set" }))],
    ["a number value", [{ filter: "one", op: "eq", value: 1 }]],
    ["a missing op", [{ filter: "one" }]],
  ])("%s is a structural error: the whole when is dropped", (_name, when) => {
    const input = doc([note({ when })]);
    expect(verdict(input)).toBe(false);
    const r = parse(input);
    expect(codesOf(r)).toEqual(["field_dropped"]);
    expect(r.diagnostics[0]).toMatchObject({ path: ["root", "children", 0, "when"] });
    expect(blockOf(r, "m")).not.toHaveProperty("when");
    expect(parse(input, true).diagnostics.map((d) => d.severity)).toContain("error");
  });

  test("an unknown op gives unknown_value: the whole when is dropped", () => {
    const input = doc([
      note({
        when: [
          { filter: "region", op: "set" },
          { filter: "region", op: "gt", value: "a" },
        ],
      }),
    ]);
    expect(verdict(input)).toBe(false);
    const r = parse(input);
    expect(r.diagnostics.map((d) => [d.code, d.severity])).toEqual([["unknown_value", "warning"]]);
    expect(blockOf(r, "m")).not.toHaveProperty("when");
    const strict = parse(input, true);
    expect(codesOf(strict)).toEqual(["unknown_value"]);
    expect(strict.diagnostics[0]?.severity).toBe("error");
  });

  // A newer operator is likely to bring a newer value shape: the value is not judged.
  test.each([
    ["a number", { filter: "region", op: "gt", value: 5 }],
    ["an object", { filter: "region", op: "gt", value: { from: 1, to: 2 } }],
  ])("an unknown op whose value is %s still gives unknown_value", (_name, condition) => {
    const input = doc([note({ when: [{ filter: "region", op: "set" }, condition] })]);
    expect(verdict(input)).toBe(false);
    const r = parse(input);
    expect(r.diagnostics.map((d) => [d.code, d.severity])).toEqual([["unknown_value", "warning"]]);
    expect(blockOf(r, "m")).not.toHaveProperty("when");
    const strict = parse(input, true);
    expect(strict.diagnostics.map((d) => [d.code, d.severity])).toEqual([
      ["unknown_value", "error"],
    ]);
  });

  test.each([
    ["a known op with a bad value", { filter: "one", op: "eq", value: 1 }],
    ["a condition without op", { filter: "one" }],
    ["a condition without filter", { op: "gt", value: 5 }],
  ])("an unknown op next to %s stays field_dropped", (_name, broken) => {
    const input = doc([note({ when: [{ filter: "region", op: "gt", value: 5 }, broken] })]);
    expect(verdict(input)).toBe(false);
    const r = parse(input);
    expect(codesOf(r)).toEqual(["field_dropped"]);
    expect(blockOf(r, "m")).not.toHaveProperty("when");
  });

  test.each([
    ["a filter that does not exist", { filter: "nope", op: "set" }],
    ["eq with an array", { filter: "one", op: "eq", value: ["east"] }],
    ["eq without a value", { filter: "one", op: "eq" }],
    ["in with a string", { filter: "one", op: "in", value: "east" }],
    ["in with no values", { filter: "one", op: "in", value: [] }],
    ["in with 51 values", { filter: "one", op: "in", value: Array(51).fill("a") }],
    ["set with a value", { filter: "one", op: "set", value: "east" }],
    ["unset with a value", { filter: "one", op: "unset", value: [] }],
    ["eq on a search filter", { filter: "q", op: "eq", value: "east" }],
    ["in on a date_range filter", { filter: "period", op: "in", value: ["a"] }],
  ])("%s gives when_invalid: the whole when is dropped", (_name, condition) => {
    const input = doc([note({ when: [{ filter: "region", op: "set" }, condition] })]);
    expectSemantic(input, "when_invalid");
    const r = parse(input);
    expect(blockOf(r, "m")).not.toHaveProperty("when");
    expect(r.diagnostics[0]).toMatchObject({
      path: ["root", "children", 0, "when", 1],
      blockId: "m",
    });
  });

  test("a filter that was dropped counts as missing", () => {
    const input = doc([note({ when: [{ filter: "gone", op: "set" }] })], {
      filters: [{ id: "gone", type: "select", bindings: [{ dataset: "nope", field: "region" }] }],
    });
    expect(codesOf(parse(input))).toEqual(["filter_binding_invalid", "when_invalid"]);
  });
});

const urlDoc = (dataset: unknown, block: object = chart()) =>
  doc([block, note()], { datasets: { d: dataset }, filters: [] });
const longUrl = (length: number) => `https://example.com/${"a".repeat(length - 20)}`;

const severitiesOf = (r: Result) => r.diagnostics.map((d) => `${d.code}:${d.severity}`).sort();
// ADR 0002 D-8: only a url dataset is downgraded to a warning in tolerant mode.
const URL_INVALID = {
  tolerant: ["dataset_invalid:warning", "dataset_unusable:warning"],
  strict: ["dataset_invalid:error", "dataset_unusable:error"],
};

describe("url dataset", () => {
  test.each([
    ["https", URL_DS],
    ["http, csv", { ...URL_DS, url: "http://localhost:3000/a.csv?x=1", format: "csv" }],
    ["a URL of 2048 characters", { ...URL_DS, url: longUrl(2048) }],
    ["x-* keys", { ...URL_DS, "x-owner": "batch" }],
  ])("accepts %s", (_name, dataset) => {
    const input = urlDoc(dataset);
    expect(verdict(input)).toBe(true);
    const r = parse(input, true);
    expect(r.diagnostics).toEqual([]);
    expect(r.success && r.document.datasets.d).toMatchObject({ status: "ok", dataset });
  });

  const { url: _url, ...noUrl } = URL_DS;
  const { columns: _columns, ...noColumns } = URL_DS;
  test.each([
    ["no url", noUrl],
    ["an ftp: URL", { ...URL_DS, url: "ftp://example.com/a.json" }],
    ["a relative URL", { ...URL_DS, url: "/a.json" }],
    ["a URL without a host", { ...URL_DS, url: "https:///a.json" }],
    ["a URL with a space", { ...URL_DS, url: "https://example.com/a b" }],
    ["a URL of 2049 characters", { ...URL_DS, url: longUrl(2049) }],
    ["no columns", noColumns],
  ])("%s gives dataset_invalid and only the blocks that read it fall back", (_name, dataset) => {
    const input = urlDoc(dataset);
    expect(verdict(input)).toBe(false);
    for (const strict of [false, true]) {
      const r = parse(input, strict);
      expect(severitiesOf(r)).toEqual(URL_INVALID[strict ? "strict" : "tolerant"]);
      expect(blockOf(r, "m")).toBeDefined();
    }
  });

  test("an unknown format is unknown_value", () => {
    const input = urlDoc({ ...URL_DS, format: "xml" });
    expect(verdict(input)).toBe(false);
    expect(codesOf(parse(input))).toEqual(["dataset_unusable", "unknown_value"]);
  });

  test("an unknown key warns in tolerant mode and is an error in strict mode", () => {
    const input = urlDoc({ ...URL_DS, headers: { a: "b" } });
    expect(verdict(input)).toBe(false);
    const tolerant = parse(input);
    expect(tolerant.diagnostics.map((d) => [d.code, d.severity])).toEqual([
      ["unknown_key", "warning"],
    ]);
    expect(tolerant.success && tolerant.document.datasets.d?.status).toBe("ok");
    const strict = parse(input, true);
    expect(codesOf(strict)).toContain("unknown_key");
    expect(strict.diagnostics[0]?.severity).toBe("error");
  });

  test("a repeated column key gives dataset_invalid", () => {
    const input = urlDoc({ ...URL_DS, columns: [...COLUMNS, COLUMNS[0]] });
    expect(severitiesOf(parse(input))).toEqual(URL_INVALID.tolerant);
    expect(severitiesOf(parse(input, true))).toEqual(URL_INVALID.strict);
  });

  const INLINE_NO_ROWS = { type: "inline", columns: COLUMNS };
  const REF_NO_KEY = { type: "ref", columns: COLUMNS };
  test.each([
    ["an inline dataset without rows", INLINE_NO_ROWS],
    ["a ref dataset without sourceKey", REF_NO_KEY],
    ["an inline dataset with a repeated column", { ...INLINE, columns: [...COLUMNS, COLUMNS[0]] }],
    [
      "a ref dataset with a repeated column",
      { type: "ref", sourceKey: "s", columns: [...COLUMNS, COLUMNS[0]] },
    ],
  ])("%s stays an error in both modes", (_name, dataset) => {
    for (const strict of [false, true])
      expect(severitiesOf(parse(urlDoc(dataset), strict))).toEqual(URL_INVALID.strict);
  });

  test("a column format that does not fit the column is dropped", () => {
    const columns = [
      { key: "region", type: "string" },
      { key: "sales", type: "number", format: { style: "currency" } },
    ];
    const r = parse(urlDoc({ ...URL_DS, columns }));
    expect(codesOf(r)).toEqual(["format_combination"]);
  });

  test("a chart that names a column the dataset does not declare falls back", () => {
    const input = urlDoc(URL_DS, chart({ x: "nope" }));
    expect(codesOf(parse(input))).toEqual(["column_not_found"]);
  });

  test("a table that names a column the dataset does not declare loses the name", () => {
    const table = { id: "t", type: "table", dataset: "d", props: { columns: ["region", "nope"] } };
    const r = parse(urlDoc(URL_DS, table));
    expect(codesOf(r)).toEqual(["table_reference_removed"]);
    expect(propsOf(r, "t").columns).toEqual(["region"]);
  });

  test("transform on a url dataset is ignored with transform_invalid", () => {
    const input = urlDoc(URL_DS, chart({}, { transform: { limit: 1 } }));
    const r = parse(input);
    expect(codesOf(r)).toEqual(["transform_invalid"]);
    expect(blockOf(r, "c")).not.toHaveProperty("transform");
  });

  test("a chart on a ref dataset is still rejected", () => {
    const input = urlDoc({ type: "ref", sourceKey: "s", columns: COLUMNS });
    expect(codesOf(parse(input))).toEqual(["chart_ref_dataset"]);
  });
});

describe("filter bindings to a url dataset", () => {
  const bound = (filter: object, datasets: object = { d: URL_DS }) =>
    doc([note()], { datasets, filters: [filter] });
  const bindingsOf = (r: Result) => (r.success ? r.document.filters[0]?.bindings : undefined);
  const to = (field: string, dataset = "d") => ({ dataset, field });

  test.each([
    ["a missing column", { id: "f", type: "search", bindings: [to("nope")] }],
    ["a type mismatch", { id: "f", type: "date_range", bindings: [to("sales")] }],
    ["a select without options", { id: "f", type: "select", bindings: [to("region")] }],
    ["a multi_select without options", { id: "f", type: "multi_select", bindings: [to("region")] }],
  ])("%s gives filter_binding_invalid", (_name, filter) => {
    expectSemantic(bound(filter), "filter_binding_invalid");
  });

  test.each([
    ["written options", { id: "f", type: "select", options: ["east"] }],
    ["a search", { id: "f", type: "search" }],
  ])("%s keeps the binding", (_name, filter) => {
    const input = bound({ ...filter, bindings: [to("region")] });
    const r = parse(input, true);
    expect(r.diagnostics).toEqual([]);
    expect(bindingsOf(r)).toEqual([to("region")]);
  });

  test("with an inline binding too, the options come from it and both bindings stay", () => {
    const bindings = [to("region"), to("region", "i")];
    const input = bound({ id: "f", type: "select", bindings }, { d: URL_DS, i: INLINE });
    const r = parse(input, true);
    expect(r.diagnostics).toEqual([]);
    expect(bindingsOf(r)).toEqual(bindings);
  });
});

describe("exported query types", () => {
  test("describe a query and its state", () => {
    const filters: ResolvedFilter[] = [
      { id: "f", type: "search", conditions: [{ field: "region", op: "contains", value: "e" }] },
    ];
    const state: InitialQueryState = {
      switch: { s: "a" },
      sort: { t: [{ field: "region", dir: "asc" }] },
      filters: { f: "e" },
      openSections: { x: true },
    };
    const query: InitialQuery = {
      datasetKey: "d",
      sourceKey: "s",
      page: 0,
      pageSize: 50,
      sort: state.sort?.t,
      filters,
      purpose: "screen",
    };
    expect(query.purpose).toBe("screen");
  });
});
