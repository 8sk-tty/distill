// What the parser does past each size limit (m9.md 3.1, 3.2, 3.4, 3.6, 3.7). Small documents are in
// fixtures/limits and get small `limits` here; large ones are generated.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import {
  defineSchemaBlock,
  type Diagnostic,
  type DiagnosticCode,
  type DistillLimits,
  getInitialQueries,
  type ParseOptions,
  safeParseDocument,
} from "../src/index.ts";
import { boundValue } from "../src/bounded.ts";

type Json = any; // oxlint-disable-line typescript/no-explicit-any -- documents are edited freely here

const fixture = (name: string): Json =>
  JSON.parse(readFileSync(join(import.meta.dir, "fixtures", "limits", `${name}.json`), "utf8"));

function parse(input: unknown, options: ParseOptions = {}) {
  const r = safeParseDocument(input, options);
  if (!r.success) throw new Error(JSON.stringify(r.diagnostics.slice(0, 3)));
  return r;
}

type Parsed = ReturnType<typeof parse>;

const codes = (diagnostics: Diagnostic[]) => diagnostics.map((d) => d.code);
const child = (r: Parsed, i: number): Json =>
  r.document.root.status === "ok" && r.document.root.children[i];
const sales = (r: Parsed): Json =>
  r.document.datasets["sales"]?.status === "ok" && r.document.datasets["sales"].dataset;

const grid = (children: unknown[], extra: Record<string, unknown> = {}): Json => ({
  version: "1",
  meta: { title: "t" },
  ...extra,
  root: { id: "root", type: "grid", children },
});
const md = (id: string, content = "ok") => ({ id, type: "markdown", props: { content } });

/**
 * `input` within the limits `at` says nothing and cuts nothing; past the limits `over` it says only
 * `code`: a semantic warning, an error in strict mode. Returns the tolerant result of `over`.
 */
function limitCase(
  code: DiagnosticCode,
  input: unknown,
  at: Partial<DistillLimits>,
  over: Partial<DistillLimits>,
): Parsed {
  const within = parse(input, { limits: at, strict: true });
  expect(within.diagnostics).toEqual([]);
  expect(within.document.truncated).toBeUndefined();
  for (const strict of [false, true]) {
    const r = parse(input, { limits: over, strict });
    expect(r.diagnostics.length).toBeGreaterThan(0);
    for (const d of r.diagnostics)
      expect([d.code, d.severity, d.category]).toEqual([
        code,
        strict ? "error" : "warning",
        "semantic",
      ]);
  }
  return parse(input, { limits: over });
}

describe("maxBlocks", () => {
  test("blocks after the limit are dropped, with one notice", () => {
    const r = limitCase(
      "blocks_limit_exceeded",
      fixture("blocks"),
      { maxBlocks: 4 },
      { maxBlocks: 2 },
    );
    expect(r.document.root.status === "ok" && r.document.root.children.length).toBe(1);
    expect(r.diagnostics).toHaveLength(1);
    expect(r.document.truncated).toEqual({ blocks: 2, filters: 0, datasets: [] });
  });

  test("the dropped-block count stops at 100,000", () => {
    const many = Array.from({ length: 100_010 }, (_, i) => md(`m${i}`));
    const r = parse(grid(many), { limits: { maxBlocks: 1 } });
    expect(r.document.truncated?.blocks).toBe(100_000);
    expect(r.diagnostics[0]?.message).toContain("100,000+");
  });
});

describe("datasets", () => {
  test("maxRowsPerDataset keeps the first rows", () => {
    const r = limitCase(
      "dataset_rows_truncated",
      fixture("dataset"),
      { maxRowsPerDataset: 3 },
      { maxRowsPerDataset: 2 },
    );
    expect(sales(r).rows.map((row: Json) => row.region)).toEqual(["northern", "southern"]);
    expect(r.document.truncated?.datasets).toEqual([{ id: "sales", rows: true, values: false }]);
  });

  test("maxColumnsPerDataset keeps the first columns; cells of the others say nothing", () => {
    limitCase(
      "dataset_columns_truncated",
      fixture("dataset"),
      { maxColumnsPerDataset: 3 },
      { maxColumnsPerDataset: 2 },
    );
    const input = fixture("dataset");
    input.datasets.sales.rows[0].note = { not: "a cell" };
    const r = parse(input, { limits: { maxColumnsPerDataset: 2 }, strict: true });
    expect(codes(r.diagnostics)).toEqual(["dataset_columns_truncated"]);
    expect(sales(r).columns.map((c: Json) => c.key)).toEqual(["region", "sales"]);
    expect(r.document.truncated?.datasets).toEqual([{ id: "sales", rows: false, values: true }]);
  });

  test("a block that reads a cut column reports column_not_found", () => {
    const r = parse(fixture("repeat"), { limits: { maxColumnsPerDataset: 1 } });
    expect(codes(r.diagnostics)).toContain("column_not_found");
  });

  test("maxCellsPerDataset cuts whole rows", () => {
    const r = limitCase(
      "dataset_rows_truncated",
      fixture("dataset"),
      { maxCellsPerDataset: 9 },
      { maxCellsPerDataset: 8 },
    );
    expect(sales(r).rows).toHaveLength(2);
  });

  test("an over-long cell becomes null", () => {
    const r = limitCase(
      "string_too_long",
      fixture("dataset"),
      { maxStringLength: 8 },
      { maxStringLength: 6 },
    );
    expect(sales(r).rows.map((row: Json) => row.region)).toEqual([null, null, "east"]);
    expect(r.document.truncated?.datasets).toEqual([{ id: "sales", rows: false, values: true }]);
  });

  test("the column limit applies to ref datasets, the row limit does not", () => {
    const columns = [
      { key: "a", type: "string" },
      { key: "b", type: "string" },
    ];
    const input = grid([md("a")], { datasets: { d: { type: "ref", sourceKey: "k", columns } } });
    const r = parse(input, { limits: { maxColumnsPerDataset: 1, maxRowsPerDataset: 1 } });
    expect(codes(r.diagnostics)).toEqual(["dataset_columns_truncated"]);
  });

  test("claims are checked against the rows that are left", () => {
    const r = parse(fixture("claims"), { limits: { maxRowsPerDataset: 2 } });
    expect(codes(r.diagnostics)).toEqual(["dataset_rows_truncated", "claim_row_not_found"]);
  });
});

describe("maxStringLength", () => {
  test("an over-long optional field is dropped, a required one costs the block", () => {
    const input = grid([{ ...md("a"), title: "x".repeat(11) }, md("b", "y".repeat(11))]);
    const r = limitCase("string_too_long", input, { maxStringLength: 11 }, { maxStringLength: 10 });
    expect(child(r, 0).status).toBe("ok");
    expect(child(r, 0).block.title).toBeUndefined();
    expect(child(r, 1)).toMatchObject({ status: "invalid", reason: "string_too_long", id: "b" });
  });

  test("length is counted in code points", () => {
    const r = parse(grid([md("a", "😀".repeat(8))]), { limits: { maxStringLength: 8 } });
    expect(r.diagnostics).toEqual([]);
  });

  test("an over-long id, column key or filter binding costs its unit only", () => {
    const long = "z".repeat(20);
    const input = grid([md(long), md("b")], {
      datasets: { d: { type: "inline", columns: [{ key: long, type: "string" }], rows: [] } },
      filters: [{ id: "f", type: "search", bindings: [{ dataset: "d", field: long }] }],
    });
    const r = limitCase("string_too_long", input, { maxStringLength: 20 }, { maxStringLength: 10 });
    expect(child(r, 0)).toMatchObject({ status: "invalid", reason: "string_too_long" });
    expect(child(r, 1).status).toBe("ok");
    expect(r.document.datasets["d"]).toMatchObject({
      status: "invalid",
      reason: "string_too_long",
    });
    expect(r.document.filters).toEqual([]);
    expect(r.document.truncated?.filters).toBe(1);
  });

  test("meta and top-level strings are limited too", () => {
    const input = grid([md("a")]);
    input.meta = { title: "t".repeat(11), subtitle: "ok" };
    input.$schema = "s".repeat(11);
    const r = limitCase("string_too_long", input, { maxStringLength: 11 }, { maxStringLength: 10 });
    expect(r.document.meta.title).toBe("");
    expect(r.document.$schema).toBeUndefined();
  });

  test("image src has its own limit, whatever maxStringLength is", () => {
    const prefix = "data:image/png;base64,";
    const image = (length: number) =>
      grid([
        {
          id: "i",
          type: "image",
          props: { src: prefix + "A".repeat(length - prefix.length), alt: "" },
        },
      ]);
    for (const length of [100_001, 3_000_000])
      expect(parse(image(length), { strict: true }).diagnostics).toEqual([]);
    expect(parse(image(3_000_000), { limits: { maxStringLength: 10 } }).diagnostics).toEqual([]);
    expect(parse(image(3_000_001)).diagnostics.map((d) => [d.code, d.category])).toEqual([
      ["block_invalid", "structural"],
    ]);
  });

  // Every `maxLength` of the published schema is a field that keeps its own limit.
  test("fields with their own maxLength are not limited again", () => {
    const x = "x".repeat(40);
    const own = { source: x, footnote: x, emptyMessage: x };
    const input = grid(
      [
        {
          id: "c",
          type: "chart",
          dataset: "sales",
          ...own,
          props: {
            chartType: "bar",
            x: "region",
            series: [{ field: "sales" }],
            alt: x,
            axes: { primary: { label: x }, secondary: { label: x } },
            referenceLines: [{ value: 1, label: x }],
            annotations: [{ x: "east", text: x }],
          },
        },
        {
          id: "t",
          type: "table",
          dataset: "sales",
          props: { sparklines: [{ key: "s", label: x, columns: ["sales", "sales"] }] },
        },
        {
          id: "k",
          type: "kpi_grid",
          props: { items: [{ label: "l", value: 1, target: { value: 2, label: x } }] },
        },
        {
          id: "i",
          type: "insight",
          props: {
            summary: "s",
            refs: [{ blockId: "c", label: x }],
            claims: [
              { text: x, dataset: "sales", field: "sales", where: { region: "east" }, value: 3 },
            ],
          },
        },
        { id: "s", type: "section", props: { accordionGroup: x, notes: x }, children: [] },
        { id: "o", type: "callout", props: { tone: "info", body: x } },
        {
          id: "m",
          type: "image",
          props: { src: `https://example.com/${x}.png`, alt: x, caption: x },
        },
        { id: "d", type: "divider", props: { label: x } },
      ],
      {
        datasets: {
          sales: fixture("dataset").datasets.sales,
          u: { type: "url", url: `https://example.com/${x}`, columns: [] },
        },
      },
    );
    input.meta = { title: "t", author: x, confidentiality: x };
    const r = parse(input, { limits: { maxStringLength: 30 }, strict: true });
    expect(r.diagnostics).toEqual([]);
  });

  test("x-* is not looked at", () => {
    const input = grid([{ ...md("a"), "x-note": "x".repeat(20) }]);
    expect(parse(input, { limits: { maxStringLength: 10 }, strict: true }).diagnostics).toEqual([]);
  });

  test("a custom block's props are limited before the host's schema, without touching prototypes", () => {
    let seen: Json;
    const block = defineSchemaBlock({
      name: "c",
      props: z.custom<unknown>((v) => ((seen = v), true)),
    });
    const props = JSON.parse('{"__proto__":{"a":"xxxxxxxxxxx"},"list":[]}') as Json;
    props.list = Array.from({ length: 100_000 }, () => "xxxxxxxxxxx");
    const r = parse(grid([{ id: "a", type: "custom", name: "c", props }]), {
      blocks: [block],
      limits: { maxStringLength: 10 },
    });
    expect(Object.getPrototypeOf(seen)).toBe(Object.prototype);
    expect(Object.getOwnPropertyDescriptor(seen, "__proto__")?.value).toEqual({});
    expect(seen.list).toEqual([]);
    expect(props.list).toHaveLength(100_000);
    expect(r.diagnostics).toHaveLength(101);
  });
});

describe("filters", () => {
  test("maxFilters drops the filters after the limit", () => {
    const r = limitCase(
      "filters_limit_exceeded",
      fixture("filters"),
      { maxFilters: 2 },
      { maxFilters: 1 },
    );
    expect(r.document.filters.map((f) => f.id)).toEqual(["f1"]);
    expect(r.document.truncated).toEqual({ blocks: 0, filters: 1, datasets: [] });
  });

  test("a dropped filter with a default, named by `when`, is counted", () => {
    const input = fixture("filters");
    input.filters[1].defaultValue = "n";
    input.root.children[0].when = [{ filter: "f2", op: "set" }];
    const kept = parse(input, { limits: { maxFilters: 2 }, strict: true });
    expect(kept.diagnostics).toEqual([]);
    const r = parse(input, { limits: { maxFilters: 1 } });
    expect(codes(r.diagnostics)).toEqual(["filters_limit_exceeded", "when_invalid"]);
    expect(r.document.truncated?.filters).toBe(1);
    expect(child(r, 0).status).toBe("ok");
  });

  test("maxOptionsPerFilter counts the values of the data when no options are written", () => {
    const r = limitCase(
      "filter_options_limit_exceeded",
      fixture("filters"),
      { maxOptionsPerFilter: 3 },
      { maxOptionsPerFilter: 2 },
    );
    expect(r.document.filters.map((f) => f.id)).toEqual(["f2"]);
    expect(r.document.truncated?.filters).toBe(1);
  });

  test("maxOptionsPerFilter counts written options", () => {
    const input = fixture("filters");
    input.filters[0].options = ["a", "b", "c", "d"];
    input.filters[0].defaultValue = "a";
    limitCase(
      "filter_options_limit_exceeded",
      input,
      { maxOptionsPerFilter: 4 },
      { maxOptionsPerFilter: 3 },
    );
  });

  test("the default limit is 1,000 distinct values", () => {
    const input = (n: number) =>
      grid([md("a")], {
        datasets: {
          d: {
            type: "inline",
            columns: [{ key: "k", type: "number" }],
            rows: Array.from({ length: n }, (_, k) => ({ k })),
          },
        },
        filters: [{ id: "f", type: "multi_select", bindings: [{ dataset: "d", field: "k" }] }],
      });
    expect(parse(input(1000)).document.filters).toHaveLength(1);
    expect(parse(input(1001)).document.filters).toHaveLength(0);
  });

  test("a filter that a cut column takes off one of its datasets is counted, and kept", () => {
    const set = (keys: string[]) => ({
      type: "inline",
      columns: keys.map((key) => ({ key, type: "string" })),
      rows: [Object.fromEntries(keys.map((key) => [key, "x"]))],
    });
    const input = grid([md("a")], {
      datasets: { a: set(["region"]), b: set(["other", "region"]) },
      filters: [
        {
          id: "f",
          type: "select",
          bindings: ["a", "b"].map((dataset) => ({ dataset, field: "region" })),
        },
      ],
    });
    expect(parse(input).document.truncated).toBeUndefined();
    const { document } = parse(input, { limits: { maxColumnsPerDataset: 1 } });
    expect(document.filters[0]?.bindings.map((b) => b.dataset)).toEqual(["a"]);
    expect(document.truncated?.filters).toBe(1);

    // Counted once, also when the choices are too many as well.
    input.datasets.a.rows = [{ region: "x" }, { region: "y" }];
    const both = parse(input, { limits: { maxColumnsPerDataset: 1, maxOptionsPerFilter: 1 } });
    expect(both.document.filters).toEqual([]);
    expect(both.document.truncated?.filters).toBe(1);

    // A binding that was wrong from the start is not the work of a limit.
    input.datasets.a.rows = [{ region: "x" }];
    input.filters[0].bindings[1].field = "nope";
    const wrong = parse(input, { limits: { maxColumnsPerDataset: 1 } }).document;
    expect(wrong.truncated?.filters ?? 0).toBe(0);
  });

  test("a condition a limit removes from a block's transform is counted: its rows are unfiltered", () => {
    const table = (values: string[]) => ({
      id: "t",
      type: "table",
      dataset: "d",
      transform: { filter: values.map((value) => ({ field: "region", op: "eq", value })) },
    });
    const input = (...blocks: unknown[]) =>
      grid(blocks, {
        datasets: {
          d: {
            type: "inline",
            columns: [{ key: "region", type: "string" }],
            rows: [{ region: "a" }],
          },
        },
      });
    const lost = (doc: unknown) =>
      parse(doc, { limits: { maxStringLength: 20 } }).document.truncated?.filters ?? 0;
    const long = "x".repeat(21);
    expect(lost(input(table(["a"])))).toBe(0);
    expect(lost(input(table([long])))).toBe(1);
    expect(lost(input(table([long, "a", long])))).toBe(2);
    const template = { ...table([long]), dataset: undefined };
    const each = { id: "each", type: "repeat", dataset: "d", props: { by: "region", template } };
    expect(lost(input(each))).toBe(1);
  });

  test("a filter whose default a limit removes is kept and counted once", () => {
    const input = fixture("filters");
    const long = "x".repeat(41);
    input.filters[1].type = "search";
    delete input.filters[1].options;
    input.filters[1].defaultValue = "";
    expect(parse(input).document.truncated).toBeUndefined();
    input.filters[1].defaultValue = long;
    expect(parse(input).document.truncated).toBeUndefined();
    const { document } = parse(input, { limits: { maxStringLength: 40 } });
    expect(document.filters.map((f) => [f.id, f.defaultValue])).toEqual([
      ["f1", undefined],
      ["f2", undefined],
    ]);
    expect(document.truncated).toEqual({ blocks: 0, filters: 1, datasets: [] });
  });

  test("a condition on a column a limit removed is counted, one on an unknown column is not", () => {
    const table = (field: string) => ({
      id: "t",
      type: "table",
      dataset: "d",
      transform: {
        filter: [{ field, op: "eq", value: "x" }],
        sort: [{ field, direction: "asc" }],
      },
    });
    const lost = (block: unknown) => {
      const columns = ["a", "region"].map((key) => ({ key, type: "string" }));
      const datasets = { d: { type: "inline", columns, rows: [{ a: "x", region: "x" }] } };
      const limits = { maxColumnsPerDataset: 1 };
      return parse(grid([block], { datasets }), { limits }).document.truncated?.filters ?? 0;
    };
    expect(lost(table("a"))).toBe(0);
    expect(lost(table("region"))).toBe(1);
    expect(lost(table("nope"))).toBe(0);
    const template = { ...table("region"), dataset: undefined };
    const each = { id: "each", type: "repeat", dataset: "d", props: { by: "a", template } };
    expect(lost(each)).toBe(1);
  });

  test("a default whose rows a limit removed is counted: it is no longer one of the choices", () => {
    const lost = (filter: object, limits: Partial<DistillLimits> = { maxRowsPerDataset: 2 }) => {
      const datasets = {
        d: {
          type: "inline",
          columns: [{ key: "region", type: "string" }],
          rows: ["east", "north", "west"].map((region) => ({ region })),
        },
      };
      const bindings = [{ dataset: "d", field: "region" }];
      const filters = [{ id: "f", type: "select", bindings, ...filter }];
      return parse(grid([md("a")], { datasets, filters }), { limits }).document.truncated?.filters;
    };
    expect(lost({ defaultValue: "west" })).toBe(1);
    expect(lost({ defaultValue: "east" })).toBe(0);
    expect(lost({ defaultValue: "" })).toBe(0);
    expect(lost({})).toBe(0);
    // Written choices do not come from the rows.
    expect(lost({ defaultValue: "west", options: ["east", "west"] })).toBe(0);
    // Nothing was cut: the default was wrong from the start.
    expect(lost({ defaultValue: "nope" }, {})).toBeUndefined();
    // One default that is left still filters.
    expect(lost({ type: "multi_select", defaultValue: ["east", "west"] })).toBe(0);
    expect(lost({ type: "multi_select", defaultValue: ["west"] })).toBe(1);
  });

  test("getInitialQueries and the parsed document agree on the filters", () => {
    const columns = [{ key: "region", type: "string" }];
    const input = grid([{ id: "t", type: "table", dataset: "r" }], {
      datasets: { r: { type: "ref", sourceKey: "k", columns } },
      filters: ["a", "b"].map((id) => ({
        id,
        type: "select",
        options: ["n"],
        defaultValue: "n",
        bindings: [{ dataset: "r", field: "region" }],
      })),
    });
    const limits = { maxFilters: 1 };
    const [query] = getInitialQueries(input, { mode: "dashboard", limits });
    const parsed = parse(input, { limits }).document.filters.map((f) => f.id);
    expect(parsed).toEqual(["a"]);
    expect(query?.filters?.map((f) => f.id)).toEqual(parsed);
  });
});

describe("repeat, claims, charts", () => {
  const replicas = (r: Parsed): number => child(r, 0).block.props.max;

  test("maxRepeatInstances lowers max (24 when not written)", () => {
    const r = limitCase(
      "repeat_limit_exceeded",
      fixture("repeat"),
      { maxRepeatInstances: 24 },
      { maxRepeatInstances: 2 },
    );
    expect(replicas(r)).toBe(2);
    const input = fixture("repeat");
    input.root.children[0].props.max = 24;
    expect(replicas(parse(input, { limits: { maxRepeatInstances: 10 } }))).toBe(10);
    input.root.children[0].props.max = 10;
    expect(parse(input, { limits: { maxRepeatInstances: 10 } }).diagnostics).toEqual([]);
  });

  test("a repeat without max is reported only when the limit leaves replicas out", () => {
    const limits = { maxRepeatInstances: 3 };
    const found = (change: (input: Json) => void) => {
      const input = fixture("repeat");
      delete input.root.children[0].props.max;
      change(input);
      const r = parse(input, { limits, strict: true });
      return [replicas(r), codes(r.diagnostics)];
    };
    const values = (n: number) => Array.from({ length: n }, (_, i) => `r${i}`);
    const url = (input: Json) => {
      const { columns } = input.datasets.sales;
      input.datasets.sales = { type: "url", url: "https://example.com/a.json", columns };
    };
    const rows = (n: number) => (input: Json) => {
      input.datasets.sales.rows = values(n).map((region) => ({ region, sales: 1 }));
    };
    const write = (n: number) => (input: Json) => {
      url(input);
      input.root.children[0].props.values = values(n);
    };
    expect(found(rows(3))).toEqual([3, []]);
    expect(found(rows(4))).toEqual([3, ["repeat_limit_exceeded"]]);
    expect(found(write(3))).toEqual([3, []]);
    expect(found(write(4))).toEqual([3, ["repeat_limit_exceeded"]]);
    // Its values are not known yet.
    expect(found(url)).toEqual([3, []]);
  });

  test("maxClaimsPerInsight checks the first claims only", () => {
    limitCase(
      "claims_limit_exceeded",
      fixture("claims"),
      { maxClaimsPerInsight: 3 },
      { maxClaimsPerInsight: 2 },
    );
    const input = fixture("claims");
    input.root.children[0].props.claims[2].field = "nope";
    const r = parse(input, { limits: { maxClaimsPerInsight: 2 }, strict: true });
    expect(codes(r.diagnostics)).toEqual(["claims_limit_exceeded"]);
    expect(child(r, 0).block.props.claims).toHaveLength(2);
  });

  test("maxInsightItems reports each longer list and keeps every item", () => {
    const input = fixture("claims");
    const props = input.root.children[0].props;
    delete props.claims;
    props.highlights = ["a", "b", "c"].map((text) => ({ text }));
    const over = { maxInsightItems: 2 };
    limitCase("insight_items_limit_exceeded", input, { maxInsightItems: 3 }, over);
    props.concerns = props.highlights;
    const r = parse(input, { limits: over });
    expect(r.diagnostics.map((d: { path: unknown[] }) => d.path.at(-1))).toEqual([
      "highlights",
      "concerns",
    ]);
    expect(child(r, 0).block.props.highlights).toHaveLength(3);
    expect(child(r, 0).block.props.concerns).toHaveLength(3);
  });

  test("maxCharts counts each replica, and a repeat is not cut in the middle", () => {
    const input = fixture("repeat");
    const chart = input.root.children[0].props.template;
    input.root.children.push({ ...chart, id: "after", dataset: "sales" });
    const r = limitCase("charts_limit_exceeded", input, { maxCharts: 4 }, { maxCharts: 3 });
    expect(child(r, 1)).toMatchObject({
      status: "invalid",
      reason: "charts_limit_exceeded",
      id: "after",
    });
    const small = parse(input, { limits: { maxCharts: 2 } });
    expect(child(small, 0)).toMatchObject({
      status: "invalid",
      reason: "charts_limit_exceeded",
      id: "r",
    });
    expect(child(small, 1).status).toBe("ok");
  });

  test("maxCharts counts the written values of a repeat on a url dataset, and max without them", () => {
    const input = fixture("repeat");
    const { columns } = input.datasets.sales;
    input.datasets.sales = { type: "url", url: "https://example.com/a.json", columns };
    const { props } = input.root.children[0];
    delete props.max;
    const over = (maxCharts: number) => codes(parse(input, { limits: { maxCharts } }).diagnostics);
    props.values = ["a", "b"];
    expect([over(2), over(1)]).toEqual([[], ["charts_limit_exceeded"]]);
    delete props.values;
    expect([over(24), over(23)]).toEqual([[], ["charts_limit_exceeded"]]);
  });

  test("13 repeats of 24 values: the 13th is over the default 300 charts", () => {
    const input = fixture("repeat");
    input.datasets.sales.rows = Array.from({ length: 24 }, (_, i) => ({
      region: `r${i}`,
      sales: i,
    }));
    const repeat = input.root.children[0];
    input.root.children = Array.from({ length: 13 }, (_, i) => ({ ...repeat, id: `r${i}` }));
    const r = parse(input);
    expect(codes(r.diagnostics)).toEqual(["charts_limit_exceeded", "charts_over_recommended"]);
    expect(child(r, 11).status).toBe("ok");
    expect(child(r, 12).reason).toBe("charts_limit_exceeded");
  });
});

describe("depth and cycles", () => {
  /** A leaf at depth `levels` (the root is at 0). */
  const nested = (levels: number) => {
    let node: Json = md("leaf");
    for (let i = levels - 1; i > 0; i--) node = { id: `g${i}`, type: "grid", children: [node] };
    return grid([node]);
  };
  const deepObject = (levels: number) => {
    let value: Json = {};
    for (let i = 0; i < levels; i++) value = { v: value };
    return value;
  };
  const anyProps = { blocks: [defineSchemaBlock({ name: "c", props: z.unknown() })] };
  const custom = (props: unknown) => grid([{ id: "a", type: "custom", name: "c", props }]);

  test("a lowered maxDepth gives value_too_deep; over 32 stays block_invalid", () => {
    limitCase("value_too_deep", nested(3), { maxDepth: 3 }, { maxDepth: 2 });
    expect(codes(parse(nested(33), { limits: { maxDepth: 33 } }).diagnostics)).toEqual([
      "block_invalid",
    ]);
    expect(parse(nested(32), { limits: { maxDepth: 33 } }).diagnostics).toEqual([]);
  });

  test("10,000 levels of blocks and of values do not throw", () => {
    expect(codes(parse(nested(10_000)).diagnostics)).toEqual(["block_invalid"]);
    const r = parse(custom(deepObject(10_000)), anyProps);
    expect(codes(r.diagnostics)).toEqual(["value_too_deep"]);
  });

  test("values 64 deep stay, 65 deep are removed", () => {
    // The block is at depth 1, `props` at 2 and the innermost object at `levels + 2`.
    expect(parse(custom(deepObject(62)), anyProps).diagnostics).toEqual([]);
    expect(codes(parse(custom(deepObject(63)), anyProps).diagnostics)).toEqual(["value_too_deep"]);
  });

  test("x-* that is too deep is cut without a word", () => {
    const input = grid([{ ...md("a"), "x-deep": deepObject(10_000) }]);
    const r = parse(input, { strict: true });
    expect(r.diagnostics).toEqual([]);
    expect(JSON.stringify(child(r, 0).block["x-deep"]).length).toBeLessThan(600);
  });

  test("two self-references end quickly", () => {
    const self: Json = { id: "a", type: "grid" };
    self.props = self;
    self.children = [self, self];
    const start = performance.now();
    const r = parse(grid([self]));
    expect(performance.now() - start).toBeLessThan(1000);
    expect(codes(r.diagnostics)).toContain("value_too_deep");
  });

  test("an object shared by many parents ends quickly", () => {
    let node: Json = md("leaf");
    for (let i = 0; i < 31; i++) node = { id: `g${i}`, type: "grid", children: [node, node] };
    let value: Json = { v: 1 };
    for (let i = 0; i < 60; i++) value = { a: value, b: value };
    const start = performance.now();
    parse(grid([node]));
    parse(grid([{ ...md("a"), "x-v": value }]));
    expect(performance.now() - start).toBeLessThan(1500);
  });

  test("a cyclic version does not throw", () => {
    const version: Json = {};
    version.self = version;
    const r = safeParseDocument({ ...grid([]), version });
    expect(r.success).toBe(false);
    expect(codes(r.diagnostics)).toEqual(["unsupported_version"]);
  });

  test("the input is not changed", () => {
    const input = grid([{ ...md("a"), title: "x".repeat(20), "x-deep": deepObject(100) }], {
      datasets: fixture("dataset").datasets,
    });
    const before = structuredClone(input);
    parse(input, {
      limits: { maxStringLength: 6, maxRowsPerDataset: 1, maxColumnsPerDataset: 1, maxBlocks: 1 },
    });
    expect(input).toEqual(before);
  });
});

describe("diagnostics volume", () => {
  const badCells = (rows: unknown[]) =>
    grid([md("a")], {
      datasets: { d: { type: "inline", columns: [{ key: "n", type: "number" }], rows } },
    });
  // An object is not a cell value: each one is reported.
  const rows = (n: number) => Array.from({ length: n }, () => ({ n: {} }));

  test("at most 100 per unit and code, then one with the count", () => {
    const at = parse(badCells(rows(100)));
    expect(at.diagnostics).toHaveLength(100);
    expect(codes(at.diagnostics)).not.toContain("diagnostics_truncated");
    const r = parse(badCells(rows(101)));
    expect(r.diagnostics).toHaveLength(101);
    expect(r.diagnostics[100]).toMatchObject({
      code: "diagnostics_truncated",
      severity: "warning",
      category: "semantic",
    });
    expect(r.diagnostics[100]?.message).toContain("1 more");
  });

  // The size is the point, not the speed: a slow machine may take longer than the default 5 s.
  test("400,000 invalid cells: at most 101 diagnostics, and strict stays in error", () => {
    const columns = ["n", "o", "p", "q"].map((key) => ({ key, type: "number" }));
    const data = Array.from({ length: 100_000 }, () => ({ n: {}, o: {}, p: {}, q: {} }));
    const input = grid([md("a")], { datasets: { d: { type: "inline", columns, rows: data } } });
    for (const strict of [false, true]) {
      const r = parse(input, { strict });
      expect(r.diagnostics.length).toBeGreaterThan(0);
      expect(r.diagnostics.length).toBeLessThanOrEqual(101);
      expect(r.diagnostics.at(-1)?.severity).toBe(r.diagnostics[0]?.severity as "error");
    }
  }, 60_000);

  test("a message is at most 1,000 characters", () => {
    const columns = Array.from({ length: 400 }, (_, i) => ({ key: `k${i}`, type: "money" }));
    const input = grid([md("a")], { datasets: { d: { type: "inline", columns, rows: [] } } });
    const r = parse(input);
    expect(r.diagnostics[0]?.message.length).toBe(1000);
    expect(r.diagnostics[0]?.message.endsWith("…")).toBe(true);
  });

  test("cutting diagnostics or extensions never changes validity, strict included", () => {
    const columns = Array.from({ length: 101 }, (_, i) => ({
      key: `k${i}`,
      type: "number",
      format: { style: "unit", unit: "widget" },
    }));
    const many = parse(
      grid([md("a")], { datasets: { d: { type: "inline", columns, rows: [] } } }),
      { strict: true },
    );
    expect(many.diagnostics.map((d) => d.severity)).toEqual(Array(101).fill("warning"));
    expect(many.diagnostics.at(-1)?.code).toBe("diagnostics_truncated");

    let deep: unknown = "x".repeat(11);
    for (let i = 0; i < 100; i++) deep = { deep };
    const extended = parse(grid([{ ...md("a"), "x-note": deep }]), {
      limits: { maxStringLength: 10 },
      strict: true,
    });
    expect(extended.diagnostics).toEqual([]);
  });

  test("over-long cells past the 100 named are counted", () => {
    const columns = [{ key: "s", type: "string" }];
    const data = Array.from({ length: 150 }, () => ({ s: "x".repeat(11) }));
    const r = parse(grid([md("a")], { datasets: { d: { type: "inline", columns, rows: data } } }), {
      limits: { maxStringLength: 10 },
    });
    expect(r.diagnostics).toHaveLength(101);
    expect(r.diagnostics[100]?.message).toContain("50 more");
  });
});

describe("written choices that a limit cuts", () => {
  const long = "x".repeat(30);
  const run = (
    options: unknown[],
    type = "select",
    source: object = { type: "ref", sourceKey: "r" },
  ) => {
    const columns = [{ key: "s", type: "string" }];
    const r = parse(
      grid([md("a")], {
        datasets: { d: { ...source, columns } },
        filters: [{ id: "f", type, label: "F", bindings: [{ dataset: "d", field: "s" }], options }],
      }),
      { limits: { maxStringLength: 20 } },
    );
    return [r.document?.filters?.length ?? 0, r.document?.truncated?.filters ?? 0];
  };
  const inline = { type: "inline", rows: [{ s: "a" }, { s: "b" }] };

  test("a filter that loses them all is dropped and counted, not given the values of the data", () => {
    for (const type of ["select", "multi_select"])
      for (const source of [undefined, inline])
        expect(run([long, long], type, source)).toEqual([0, 1]);
  });

  test("a filter that keeps one is kept, and one written without any reads the data", () => {
    expect(run([long, "a"])).toEqual([1, 0]);
    expect(run([], "select", inline)).toEqual([1, 0]);
  });
});

test("the count of cuts left out of a repeat's template names the repeat", () => {
  const props = Object.fromEntries(
    Array.from({ length: 150 }, (_, i) => [`p${i}`, "x".repeat(30)]),
  );
  const r = parse(
    grid(
      [
        {
          id: "r1",
          type: "repeat",
          dataset: "d",
          props: {
            by: "s",
            template: { id: "t1", type: "custom", props: { name: "n", props } },
          },
        },
      ],
      {
        datasets: {
          d: { type: "inline", columns: [{ key: "s", type: "string" }], rows: [{ s: "a" }] },
        },
      },
    ),
    { limits: { maxStringLength: 20 } },
  );
  const cut = r.diagnostics.filter((d) => /string_too_long|diagnostics_truncated/.test(d.code));
  expect(cut).toHaveLength(101);
  expect(new Set(cut.map((d) => d.blockId))).toEqual(new Set(["r1"]));
});

test("100,000 rows of 20 columns parse well under 2 s", () => {
  const columns = Array.from({ length: 20 }, (_, i) => ({ key: `c${i}`, type: "number" }));
  const rows = Array.from({ length: 100_000 }, () =>
    Object.fromEntries(columns.map((c) => [c.key, 1])),
  );
  const input = grid([{ id: "t", type: "table", dataset: "d" }], {
    datasets: { d: { type: "inline", columns, rows } },
  });
  const start = performance.now();
  const r = parse(input);
  const ms = performance.now() - start;
  console.log(`safeParseDocument 100,000x20: ${ms.toFixed(0)} ms`);
  expect(codes(r.diagnostics)).toEqual(["data_cells_over_recommended"]);
  expect(ms).toBeLessThan(2000);
});

describe("copying", () => {
  const rows = () => [{ s: "short" }, { s: "a long text" }, { s: "short" }];

  test("what is within the limits is returned as it is", () => {
    const input = { columns: [{ key: "s" }], rows: rows() };
    expect(boundValue(input, 100).value).toBe(input);
  });

  test("only what holds something cut is copied", () => {
    const input = { columns: [{ key: "s" }], rows: rows() };
    const out = boundValue(input, 5).value as typeof input;
    expect(out).not.toBe(input);
    expect(out.columns).toBe(input.columns);
    expect(out.rows[0]).toBe(input.rows[0]!);
    expect(out.rows[1]).toEqual({} as never);
    expect(out.rows[2]).toBe(input.rows[2]!);
    expect(input.rows).toEqual(rows());
  });
});
