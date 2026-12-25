// How a limit's cuts are explained and reported (m9.md 3.1, 3.2, 3.6): one problem, one diagnostic
// at its path in the input, and never a change to what a condition means.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { boundValue } from "../src/bounded.ts";
import { z } from "zod";
import {
  defineSchemaBlock,
  type Diagnostic,
  type ParseOptions,
  safeParseDocument,
} from "../src/index.ts";

type Json = any; // oxlint-disable-line typescript/no-explicit-any -- documents are edited freely here

const claimsFixture = (): Json =>
  JSON.parse(readFileSync(join(import.meta.dir, "fixtures", "limits", "claims.json"), "utf8"));

function parse(input: unknown, options: ParseOptions = {}) {
  const r = safeParseDocument(input, options);
  if (!r.success) throw new Error(JSON.stringify(r.diagnostics.slice(0, 3)));
  return r;
}

const LONG = "x".repeat(40);
const limits = { maxStringLength: 30 };
const brief = (diagnostics: Diagnostic[]) =>
  diagnostics.map((d) => `${d.severity} ${d.code} ${d.path.join(".")}`);
const child = (r: ReturnType<typeof parse>, i: number): Json =>
  r.document.root.status === "ok" && r.document.root.children[i];

const doc = (children: unknown[], extra: Record<string, unknown> = {}): Json => ({
  version: "1",
  meta: { title: "t" },
  datasets: {
    sales: {
      type: "inline",
      columns: [
        { key: "region", type: "string" },
        { key: "day", type: "date" },
        { key: "sales", type: "number" },
      ],
      rows: [{ region: "East", day: "2026-01-01", sales: 1 }],
    },
  },
  ...extra,
  root: { id: "root", type: "grid", children },
});
const md = (extra: Record<string, unknown>) => ({
  id: "m",
  type: "markdown",
  props: { content: "ok" },
  ...extra,
});
const select = { id: "r", type: "select", bindings: [{ dataset: "sales", field: "region" }] };
const table = (extra: Record<string, unknown>, props: Record<string, unknown> = {}) => ({
  id: "tb",
  type: "table",
  dataset: "sales",
  props,
  ...extra,
});

describe("cost", () => {
  let deep: unknown = 1;
  for (let i = 0; i < 65; i++) deep = [deep];
  // A 65-deep array is wrong where text belongs, cut or not: the block is invalid. A long text costs
  // only its highlight, so the block stays with none left.
  const cases = [
    ["cut deep inside", deep, {}, "block_invalid"],
    ["cut for length, each costing its entry", LONG, limits, undefined],
  ] as const;

  for (const [what, text, over, reason] of cases)
    test(`100,000 values ${what} stay about linear`, () => {
      const highlights = Array.from({ length: 100_000 }, () => ({ text }));
      const input = doc([{ id: "i", type: "insight", props: { summary: "s", highlights } }]);
      const parsed = JSON.parse(JSON.stringify(input));
      const start = performance.now();
      const r = parse(parsed, { limits: over });
      const ms = performance.now() - start;
      console.log(`100,000 values ${what}: ${Math.round(ms)} ms`);
      expect(ms).toBeLessThan(60_000);
      expect(child(r, 0).reason).toBe(reason);
      if (!reason) expect(child(r, 0).block.props.highlights).toEqual([]);
    }, 600_000);
});

describe("a limit never changes what a condition means", () => {
  test("a cut in claims[].where drops the whole claim", () => {
    const input = claimsFixture();
    const claims = input.root.children[0].props.claims;
    claims[0].where = { region: "northern", note: LONG };
    claims[0].value = 999;
    const r = parse(input, { limits });
    expect(brief(r.diagnostics)).toEqual([
      "warning string_too_long root.children.0.props.claims.0.where.note",
    ]);
    expect(child(r, 0).block.props.claims.map((c: Json) => c.text)).toEqual(["c1", "c2"]);
  });

  test("claims after a dropped one keep their index in diagnostics", () => {
    const input = claimsFixture();
    const claims = input.root.children[0].props.claims;
    claims[0].dataset = LONG;
    claims[2].value = 999;
    const r = parse(input, { limits });
    expect(brief(r.diagnostics)).toEqual([
      "warning string_too_long root.children.0.props.claims.0.dataset",
      "warning claim_mismatch root.children.0.props.claims.2",
    ]);
  });

  test("a cut in a `when` value list drops the whole `when`", () => {
    const when = [
      { filter: "r", op: "in", value: ["East", LONG] },
      { filter: "r", op: "set" },
    ];
    const r = parse(doc([md({ when })], { filters: [select] }), { limits });
    expect(brief(r.diagnostics)).toEqual([
      "warning string_too_long root.children.0.when.0.value.1",
    ]);
    expect(child(r, 0).block.when).toBeUndefined();
  });

  test("an over-long `when` condition drops the whole `when`", () => {
    const when = [{ filter: "r", op: "set" }, LONG];
    const r = parse(doc([md({ when })], { filters: [select] }), { limits });
    expect(brief(r.diagnostics)).toEqual(["warning string_too_long root.children.0.when.1"]);
    expect(child(r, 0).block.when).toBeUndefined();
  });

  test("a cut in a transform filter value drops that entry only", () => {
    const filter = [
      { field: "region", op: "in", value: ["East", LONG] },
      { field: "sales", op: "gt", value: 0 },
    ];
    const r = parse(doc([table({ transform: { filter } })]), { limits });
    expect(brief(r.diagnostics)).toEqual([
      "warning string_too_long root.children.0.transform.filter.0.value.1",
    ]);
    expect(child(r, 0).block.transform.filter).toEqual([filter[1]]);
  });

  test("a cut in a filter's default drops the whole default", () => {
    const filters = [
      {
        id: "d",
        type: "date_range",
        defaultValue: { from: LONG, to: "2026-02-01" },
        bindings: [{ dataset: "sales", field: "day" }],
      },
    ];
    const r = parse(doc([md({})], { filters }), { limits });
    expect(brief(r.diagnostics)).toEqual(["warning string_too_long filters.0.defaultValue.from"]);
    expect(r.document.filters[0]).not.toHaveProperty("defaultValue");
  });

  test("a cut in crossFilter.field drops the whole crossFilter", () => {
    const chart = {
      id: "c",
      type: "chart",
      dataset: "sales",
      props: {
        chartType: "bar",
        x: "region",
        series: [{ field: "sales" }],
        crossFilter: { filter: "r", field: LONG },
      },
    };
    const r = parse(doc([chart], { filters: [select] }), { limits });
    expect(brief(r.diagnostics)).toEqual([
      "warning string_too_long root.children.0.props.crossFilter.field",
    ]);
    expect(child(r, 0).block.props.crossFilter).toBeUndefined();
  });
});

describe("a cut explains only what it can cause", () => {
  const range = defineSchemaBlock({
    name: "range",
    props: z
      .strictObject({ min: z.number(), max: z.number(), note: z.string().optional() })
      .refine((p) => p.min <= p.max, "min must not be over max"),
  });
  const custom = (props: unknown) => ({ id: "c", type: "custom", name: "range", props });
  const cases = [
    ["a root refinement", { min: 2, max: 1, note: LONG }, false, "block_invalid"],
    ["a strict unknown key", { min: 1, max: 2, note: LONG, extra: 1 }, true, "unknown_key"],
  ] as const;

  for (const [what, props, strict, code] of cases)
    test(`${what} is still reported next to the cut`, () => {
      const r = parse(doc([custom(props)]), { limits, strict, blocks: [range] });
      expect(r.diagnostics.map((d) => d.code)).toEqual(["string_too_long", code]);
    });
});

describe("shared objects", () => {
  const roundTrip = (input: unknown) => parse(JSON.parse(JSON.stringify(input)), { limits });

  test("cuts are known at every path, as after a JSON round trip", () => {
    const item = { text: LONG };
    const highlights = [item, item];
    const input = doc([{ id: "i", type: "insight", props: { summary: "s", highlights } }]);
    const r = parse(input, { limits });
    expect(brief(r.diagnostics)).toEqual([
      "warning string_too_long root.children.0.props.highlights.0.text",
      "warning string_too_long root.children.0.props.highlights.1.text",
    ]);
    const copy = roundTrip(input);
    expect(r.diagnostics).toEqual(copy.diagnostics);
    expect(r.document).toEqual(copy.document);
  });

  test("an object shared by an extension and a checked field is read per path", () => {
    const shared = { label: LONG };
    const input = doc([md({ "x-a": shared, props: { content: "ok", other: shared } })]);
    expect(parse(input, { limits }).diagnostics).toEqual(roundTrip(input).diagnostics);
  });

  test("a document of heavily shared objects does not explode", () => {
    let tower: Json = { v: LONG };
    for (let i = 0; i < 40; i++) tower = { a: tower, b: tower };
    const input = doc([md({ props: { content: "ok", tower } })]);
    const start = performance.now();
    const r = parse(input, { limits });
    expect(performance.now() - start).toBeLessThan(2_000);
    expect(r.diagnostics.filter((d) => d.code === "string_too_long")).toHaveLength(100);
    expect(r.diagnostics.find((d) => d.code === "diagnostics_truncated")?.message).toStartWith(
      `${2 ** 40 - 100} more`,
    );
  });
});

describe("paths after an element is removed", () => {
  test("rowDetail columns keep their index", () => {
    const rowDetail = { columns: [LONG, "nope"] };
    const r = parse(doc([table({}, { rowDetail })]), { limits });
    expect(brief(r.diagnostics)).toEqual([
      "warning string_too_long root.children.0.props.rowDetail.columns.0",
      "warning column_not_found root.children.0.props.rowDetail.columns.1",
    ]);
  });

  test("the second kpi item's own error is still reported", () => {
    const kpi = { id: "k", type: "kpi_grid", props: { items: [LONG, { label: "x" }] } };
    const r = parse(doc([kpi]), { limits });
    expect(r.diagnostics.map((d) => d.code)).toEqual(["string_too_long", "block_invalid"]);
    expect(r.diagnostics[1]?.message).toContain("items[1].value");
    expect(r.diagnostics[1]?.message).not.toContain("items[0]");
  });
});

describe("a repair made by a cut adds no structural diagnostic", () => {
  const conditionalFormats = [{ column: "region", when: { op: "eq", value: LONG } }];
  const transform = { filter: [{ field: "region", op: "eq", value: LONG }] };
  const cases: [string, Json, string][] = [
    [
      "a transform filter value",
      doc([table({ transform })]),
      "root.children.0.transform.filter.0.value",
    ],
    [
      "a `when` filter",
      doc([md({ when: [{ filter: LONG, op: "set" }] })]),
      "root.children.0.when.0.filter",
    ],
    [
      "a conditional format",
      doc([table({}, { conditionalFormats })]),
      "root.children.0.props.conditionalFormats.0.when.value",
    ],
    [
      "meta.period.from",
      doc([md({})], { meta: { title: "t", period: { from: LONG, to: "2026-01-01" } } }),
      "meta.period.from",
    ],
  ];
  for (const [what, input, path] of cases)
    test(what, () => {
      expect(brief(parse(input, { limits }).diagnostics)).toEqual([
        `warning string_too_long ${path}`,
      ]);
    });
});

describe("filters lost to a limit are counted", () => {
  const filter = (field: string, dataset = "sales") => ({
    id: "f",
    type: "select",
    options: ["East"],
    bindings: [{ dataset, field }],
  });
  const lost = (input: unknown, over: ParseOptions["limits"]) => {
    const r = parse(input, { limits: over });
    expect(r.document.filters).toEqual([]);
    return r.document.truncated?.filters ?? 0;
  };

  test("a binding to a cut column", () => {
    const input = doc([md({})], { filters: [filter("day")] });
    expect(lost(input, { maxColumnsPerDataset: 1 })).toBe(1);
  });

  test("a binding to a dataset over a limit", () => {
    const input = doc([md({})], { filters: [filter("region", "big")] });
    input.datasets.big = { type: LONG };
    expect(lost(input, limits)).toBe(1);
  });

  test("a binding that is invalid for another reason is not counted", () => {
    const input = doc([md({})], { filters: [filter("nope")] });
    expect(lost(input, { maxColumnsPerDataset: 2 })).toBe(0);
  });
});

describe("an object shared across depths", () => {
  const nest = (inner: unknown, levels: number): unknown =>
    levels === 0 ? inner : { down: nest(inner, levels - 1) };

  test("one cut for depth where it is deep stays whole where it is not", () => {
    const shared = { a: { b: { c: { d: 1 } } } };
    const input = { first: nest(shared, 60), second: shared };
    expect(boundValue(input, 100)).toEqual(boundValue(JSON.parse(JSON.stringify(input)), 100));
  });
});
