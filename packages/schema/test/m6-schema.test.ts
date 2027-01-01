import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import {
  applyBlockEdit,
  checkClaims,
  documentSchema,
  getInitialQueries,
  safeParseDocument,
  toJSONSchema,
  type BlockNode,
  type Diagnostic,
} from "../src/index.ts";
import { z } from "zod";
import { blockFilters } from "../src/block-request.ts";
import { defineSchemaBlock } from "../src/blocks/schemas.ts";
import { holdsPageBreak, rendersNothing } from "../src/drawn.ts";
import { collectCollapsibles } from "../src/section-open.ts";

// M6 schema additions (m6.md §3.2, §3.3 and §6): the `repeat` block and insight `claims`.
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
  { key: "active", type: "boolean" },
  { key: "at", type: "datetime" },
  { key: "code", type: "number" },
];
const ROWS = [
  { region: "east", sales: 1, code: 3, day: "2026-01-01", active: true },
  { region: "west", sales: 0.1005, code: 4, day: "2026-01-02", active: false },
  { region: "west", sales: 5, code: 5 },
  { region: "north", sales: null, code: 6 },
];
const INLINE = { type: "inline", columns: COLUMNS, rows: ROWS };
const REF = { type: "ref", sourceKey: "s", columns: COLUMNS };
const URL_DS = { type: "url", url: "https://example.com/data.json", columns: COLUMNS };

function doc(children: object[], extra: object = {}) {
  return {
    version: "1",
    meta: { title: "t" },
    datasets: { d: INLINE, r: REF, u: URL_DS },
    ...extra,
    root: { id: "root", type: "grid", children },
  };
}

const chartTemplate = (props: object = {}, rest: object = {}) => ({
  id: "tc",
  type: "chart",
  props: { chartType: "bar", x: "day", series: [{ field: "sales" }], ...props },
  ...rest,
});
const tableTemplate = (props: object = {}, rest: object = {}) => ({
  id: "tt",
  type: "table",
  props,
  ...rest,
});
const repeat = (props: object = {}, rest: object = {}) => ({
  id: "rp",
  type: "repeat",
  dataset: "d",
  props: { by: "region", template: tableTemplate(), ...props },
  ...rest,
});

const parse = (input: unknown, strict = false) => safeParseDocument(input, { strict });
type Result = ReturnType<typeof parse>;
const seen = (r: Result) => r.diagnostics.map((d) => [d.code, d.severity, d.category]);
const walk = (n: BlockNode, out: BlockNode[] = []): BlockNode[] => {
  out.push(n);
  if (n.status === "ok") for (const c of n.children) walk(c, out);
  return out;
};
function nodeOf(r: Result, id: string): BlockNode {
  if (!r.success) throw new Error("fatal");
  const node = walk(r.document.root).find((n) =>
    n.status === "ok" ? n.block.id === id : n.id === id,
  );
  if (!node) throw new Error(`no block ${id}`);
  return node;
}
function propsOf(r: Result, id: string): Record<string, unknown> {
  const node = nodeOf(r, id);
  if (node.status !== "ok") throw new Error(`block ${id} is not ok: ${node.message}`);
  return (node.block as unknown as { props: Record<string, unknown> }).props;
}
const statusOf = (r: Result, id: string) => nodeOf(r, id).status;

/** A semantic problem: a warning in tolerant mode, an error in strict mode. */
function expectSemantic(input: unknown, code: Diagnostic["code"], structurallyValid = true) {
  expect(verdict(input)).toBe(structurallyValid);
  for (const strict of [false, true]) {
    const r = parse(input, strict);
    expect(seen(r)).toEqual([[code, strict ? "error" : "warning", "semantic"]]);
  }
}

describe("repeat", () => {
  test("a correct inline repeat keeps its template and has no children", () => {
    const input = doc([repeat({ template: chartTemplate(), max: 100, columns: 6 })]);
    expect(verdict(input)).toBe(true);
    const r = parse(input, true);
    expect(r.diagnostics).toEqual([]);
    const node = nodeOf(r, "rp");
    expect(node.status === "ok" && node.children).toEqual([]);
    expect(propsOf(r, "rp").template).toEqual(chartTemplate());
  });

  test.each<[string, object]>([
    ["a table template on a ref dataset", repeat({ values: ["east"] }, { dataset: "r" })],
    ["a url dataset without values", repeat({}, { dataset: "u" })],
    ["a number column", repeat({ by: "code", values: [3, 9] })],
    ["a date column", repeat({ by: "day", values: ["2026-01-01"] })],
    ["a boolean column on inline", repeat({ by: "active", values: [true] })],
    ["a value that is not in the data", repeat({ values: ["nowhere"] })],
    ["a custom template", repeat({ template: { id: "x", type: "custom", name: "gauge" } })],
  ])("accepts %s", (name, block) => {
    const input = doc([block]);
    expect(verdict(input)).toBe(true);
    const r = parse(input, true);
    // A custom block falls back without a registry: register it.
    const custom = safeParseDocument(input, {
      strict: true,
      blocks: [defineSchemaBlock({ name: "gauge", props: z.unknown() })],
    });
    // Neither the rows nor the values of a url are known: 24 replicas of a full table are counted.
    expect(custom.diagnostics.map((d) => d.code)).toEqual(
      name === "a url dataset without values" ? ["table_cells_over_recommended"] : [],
    );
    expect(r.success).toBe(true);
  });

  test.each<[string, object]>([
    ["by is not a column", repeat({ by: "nope" })],
    ["by is a datetime column", repeat({ by: "at" })],
    ["ref without values", repeat({}, { dataset: "r" })],
    [
      "ref with a chart template",
      repeat({ template: chartTemplate(), values: ["east"] }, { dataset: "r" }),
    ],
    [
      "ref with a custom template",
      repeat(
        { template: { id: "x", type: "custom", name: "g" }, values: ["east"] },
        { dataset: "r" },
      ),
    ],
    ["ref with a boolean by", repeat({ by: "active", values: [true] }, { dataset: "r" })],
    ["a string value on a number column", repeat({ by: "code", values: ["3"] })],
    ["a number value on a string column", repeat({ values: [3] })],
    ["a number value on a date column", repeat({ by: "day", values: [3] })],
    ["a string value on a boolean column", repeat({ by: "active", values: ["true"] })],
  ])("repeat_invalid: %s", (_name, block) => {
    const input = doc([block]);
    const r = safeParseDocument(input, {
      blocks: [defineSchemaBlock({ name: "g", props: z.unknown() })],
    });
    expect(seen(r)).toEqual([["repeat_invalid", "warning", "semantic"]]);
    expect(r.diagnostics[0]?.blockId).toBe("rp");
    expect(statusOf(r, "rp")).toBe("invalid");
    expect(verdict(input)).toBe(true);
  });

  test.each<[string, object]>([
    ["a markdown template", { id: "x", type: "markdown", props: { content: "c" } }],
    ["a repeat template", repeat({}, { id: "inner" })],
    ["a template of an unknown kind", { id: "x", type: "map" }],
  ])("repeat_invalid: %s", (_name, template) => {
    const input = doc([repeat({ template })]);
    expectSemantic(input, "repeat_invalid", false);
    expect(statusOf(parse(input), "rp")).toBe("invalid");
  });

  test.each<[string, object]>([
    ["max 0", { max: 0 }],
    ["max 101", { max: 101 }],
    ["max 1.5", { max: 1.5 }],
    ["columns 0", { columns: 0 }],
    ["columns 7", { columns: 7 }],
    ["empty values", { values: [] }],
    ["101 values", { values: Array.from({ length: 101 }, (_, i) => `v${i}`) }],
    ["a null value", { values: [null] }],
    ["no template", { template: undefined }],
    ["a template that is not an object", { template: "chart" }],
  ])("is structurally invalid: %s", (_name, props) => {
    const input = JSON.parse(JSON.stringify(doc([repeat(props)])));
    expect(verdict(input)).toBe(false);
    const r = parse(input);
    expect(r.diagnostics.map((d) => d.code)).toEqual(["block_invalid"]);
    expect(statusOf(r, "rp")).toBe("invalid");
  });

  test("needs a dataset", () => {
    const { dataset: _dataset, ...block } = repeat();
    expect(verdict(doc([block]))).toBe(false);
    expect(statusOf(parse(doc([block])), "rp")).toBe("invalid");
    const missing = parse(doc([repeat({}, { dataset: "nope" })]));
    expect(missing.diagnostics.map((d) => d.code)).toEqual(["dataset_missing"]);
  });

  test("a by naming only a prototype key is not a column", () => {
    expect(seen(parse(doc([repeat({ by: "toString" })])))).toEqual([
      ["repeat_invalid", "warning", "semantic"],
    ]);
  });

  test("template.dataset, template.when and template.title are ignored without a word", () => {
    const template = tableTemplate(
      {},
      { dataset: "nope", title: 3, when: [{ filter: "nope", op: "bad" }] },
    );
    const input = doc([repeat({ template })]);
    expect(verdict(input)).toBe(true);
    const r = parse(input, true);
    expect(r.diagnostics).toEqual([]);
    expect(propsOf(r, "rp").template).toEqual(tableTemplate());
    // The input is not mutated.
    expect(template).toHaveProperty("dataset", "nope");
  });

  test("template.layout, visibility and page breaks belong to the repeat: print.maxRows and layout.minHeight stay", () => {
    const placed = {
      visibility: ["report"],
      layout: { colSpan: 6, narrow: { hidden: true } },
      print: { breakBefore: true, keepTogether: false },
    };
    const kept = (extra: object) => {
      const input = doc([repeat({ template: tableTemplate({}, extra) })]);
      expect(verdict(input)).toBe(true);
      const r = parse(input, true);
      expect(r.diagnostics).toEqual([]);
      return propsOf(r, "rp").template;
    };
    expect(kept(placed)).toEqual(tableTemplate());
    expect(kept({ ...placed, print: { ...placed.print, maxRows: 0 } })).toEqual(
      tableTemplate({}, { print: { maxRows: 0 } }),
    );
    expect(kept({ ...placed, layout: { ...placed.layout, minHeight: 400 } })).toEqual(
      tableTemplate({}, { layout: { minHeight: 400 } }),
    );
  });

  test("the template id is not a block id of the document", () => {
    const md = { id: "tt", type: "markdown", props: { content: "c" } };
    expect(parse(doc([repeat(), md]), true).diagnostics).toEqual([]);
  });

  test("a template column that does not exist falls back with column_not_found", () => {
    const input = doc([repeat({ template: chartTemplate({ series: [{ field: "nope" }] }) })]);
    for (const strict of [false, true]) {
      const r = parse(input, strict);
      expect(r.diagnostics.map((d) => [d.code, d.blockId, d.path])).toEqual([
        ["column_not_found", "rp", ["root", "children", 0, "props", "template", "props"]],
      ]);
      expect(statusOf(r, "rp")).toBe("invalid");
    }
  });

  test("an invalid template falls back with the template's diagnostic", () => {
    const template = { id: "tc", type: "chart", props: { chartType: "bar", series: [] } };
    const r = parse(doc([repeat({ template })]));
    expect(r.diagnostics.map((d) => [d.code, d.blockId])).toEqual([["block_invalid", "rp"]]);
    expect(r.diagnostics[0]?.path.slice(0, 5)).toEqual([
      "root",
      "children",
      0,
      "props",
      "template",
    ]);
    expect(statusOf(r, "rp")).toBe("invalid");
  });

  test.each<[string, object, string]>([
    ["a chart option", chartTemplate({ referenceLines: "x" }), "referenceLines"],
    ["a table option", tableTemplate({ frozenColumns: -1 }), "frozenColumns"],
  ])("one bad optional option of the template costs that option: %s", (_n, template, option) => {
    const r = parse(doc([repeat({ template })]));
    expect(r.diagnostics.map((d) => [d.code, d.path])).toEqual([
      ["field_dropped", ["root", "children", 0, "props", "template", "props", option]],
    ]);
    const kept = propsOf(r, "rp").template as { props: object };
    expect(kept.props).not.toHaveProperty(option);
  });

  test("the template table gets the table checks", () => {
    const r = parse(doc([repeat({ template: tableTemplate({ columns: ["sales", "nope"] }) })]));
    expect(r.diagnostics.map((d) => [d.code, d.blockId])).toEqual([
      ["table_reference_removed", "rp"],
    ]);
    expect((propsOf(r, "rp").template as { props: object }).props).toEqual({ columns: ["sales"] });
  });

  test("a __proto__ total of the template table is restored", () => {
    const columns = [...COLUMNS, { key: "__proto__", type: "number" }];
    const values = JSON.parse('{"__proto__": 3}');
    const r = parse(
      doc([repeat({ template: tableTemplate({ totalRow: { values } }) })], {
        datasets: { d: { type: "inline", columns, rows: [] } },
      }),
      true,
    );
    expect(r.diagnostics).toEqual([]);
    const template = propsOf(r, "rp").template as { props: { totalRow: { values: object } } };
    expect(Object.entries(template.props.totalRow.values)).toEqual([["__proto__", 3]]);
  });

  test("the template custom block's props are checked", () => {
    const blocks = [defineSchemaBlock({ name: "g", props: z.strictObject({ n: z.number() }) })];
    const template = { id: "x", type: "custom", name: "g", props: { n: "1" } };
    const r = safeParseDocument(doc([repeat({ template })]), { blocks });
    expect(r.diagnostics.map((d) => [d.code, d.blockId])).toEqual([["block_invalid", "rp"]]);
    const unregistered = safeParseDocument(doc([repeat({ template })]), { blocks: [] });
    expect(unregistered.diagnostics.map((d) => d.code)).toEqual(["unknown_custom_block"]);
  });

  test("the repeat keeps the checks of every block: when", () => {
    const r = parse(doc([repeat({}, { when: [{ filter: "nope", op: "set" }] })]));
    expect(r.diagnostics.map((d) => d.code)).toEqual(["when_invalid"]);
    expect(statusOf(r, "rp")).toBe("ok");
  });

  describe("is a leaf for structure", () => {
    const section = {
      id: "s",
      type: "section",
      props: { collapsible: true },
      children: [repeat()],
    };

    test("numbering and collapsibles do not see the template", () => {
      const r = parse(doc([section]), true);
      expect(r.diagnostics).toEqual([]);
      if (!r.success) throw new Error("fatal");
      const collected = collectCollapsibles(r.document.root);
      expect(JSON.stringify(collected, (_k, v) => (v instanceof Map ? [...v] : v))).not.toContain(
        '"tt"',
      );
    });

    test("is drawn content and holds no page break", () => {
      const r = parse(doc([section]), true);
      for (const id of ["rp", "s"])
        for (const mode of ["dashboard", "report", "slides"] as const) {
          expect(rendersNothing(nodeOf(r, id), mode, false)).toBe(false);
          expect(holdsPageBreak(nodeOf(r, id), mode)).toBe(false);
        }
    });

    test("its initial queries are its replicas', on a ref dataset", () => {
      const input = doc([repeat({ values: ["east"] }, { dataset: "r" })]);
      const queries = getInitialQueries(input, { mode: "dashboard" });
      expect(queries.map((q) => q.filters?.map((f) => f.id))).toEqual([["repeat:rp"]]);
    });

    test("no block filters of its own", () => {
      const r = parse(doc([repeat()]));
      const node = nodeOf(r, "rp");
      if (node.status !== "ok") throw new Error("not ok");
      const source = { filters: [], values: {} } as unknown as Parameters<typeof blockFilters>[1];
      expect(blockFilters(node.block, source)).toEqual([]);
    });
  });
});

describe("filter ids starting with repeat: are reserved", () => {
  const filter = (id: string) => ({
    id,
    type: "multi_select",
    bindings: [{ dataset: "d", field: "region" }],
  });
  const ids = (r: Result) => (r.success ? r.document.filters.map((f) => f.id) : []);

  test("without a matching repeat: tolerant warns and keeps it, strict is an error", () => {
    const input = doc([repeat()], { filters: [filter("a"), filter("repeat:x")] });
    expectSemantic(input, "filter_id_reserved");
    expect(ids(parse(input))).toEqual(["a", "repeat:x"]);
    expect(parse(input).diagnostics[0]?.path).toEqual(["filters", 1, "id"]);
  });

  test("with a matching repeat: the filter is removed in both modes", () => {
    const input = doc([repeat()], { filters: [filter("repeat:rp")] });
    expectSemantic(input, "filter_id_reserved");
    expect(ids(parse(input))).toEqual([]);
    expect(ids(parse(input, true))).toEqual([]);
  });

  test("a when and a crossFilter naming the removed filter get their usual diagnostic", () => {
    const chart = {
      id: "c",
      type: "chart",
      dataset: "d",
      props: {
        chartType: "bar",
        x: "region",
        series: [{ field: "sales" }],
        crossFilter: { filter: "repeat:rp" },
      },
      when: [{ filter: "repeat:rp", op: "set" }],
    };
    const r = parse(doc([repeat(), chart], { filters: [filter("repeat:rp")] }));
    expect(r.diagnostics.map((d) => d.code).sort()).toEqual([
      "cross_filter_invalid",
      "filter_id_reserved",
      "when_invalid",
    ]);
  });
});

const insight = (claims: unknown, rest: object = {}) => ({
  id: "i",
  type: "insight",
  props: { summary: "s", claims },
  ...rest,
});
const claim = (rest: object = {}) => ({
  dataset: "d",
  where: { region: "east" },
  field: "sales",
  value: 1,
  ...rest,
});

describe("insight claims", () => {
  const CASES: [string, object, Diagnostic["code"] | undefined][] = [
    ["an exact match", claim(), undefined],
    ["a memo text", claim({ text: "sales of the east" }), undefined],
    ["a difference of exactly the tolerance", claim({ value: 0.5, tolerance: 0.5 }), undefined],
    [
      "a difference within 0.0005",
      claim({ where: { region: "west", code: 4 }, value: 0.1008, tolerance: 0.0005 }),
      undefined,
    ],
    [
      "a difference just over the tolerance",
      claim({ value: 0.5, tolerance: 0.49 }),
      "claim_mismatch",
    ],
    ["a different value", claim({ value: 2 }), "claim_mismatch"],
    ["no row", claim({ where: { region: "south" } }), "claim_row_not_found"],
    ["two rows", claim({ where: { region: "west" } }), "claim_row_not_found"],
    ["a where value of another type", claim({ where: { code: "3" } }), "claim_row_not_found"],
    [
      "a null cell matched by null",
      claim({ where: { active: null, code: 5 }, value: 5 }),
      undefined,
    ],
    ["a field that is not a number column", claim({ field: "region" }), "claim_invalid"],
    ["an unknown field", claim({ field: "nope" }), "claim_invalid"],
    ["a null cell", claim({ where: { region: "north" } }), "claim_invalid"],
    ["an unknown where column", claim({ where: { nope: 1 } }), "claim_invalid"],
    ["a prototype key in where", claim({ where: { toString: "x" } }), "claim_invalid"],
    ["a missing dataset", claim({ dataset: "nope" }), "claim_invalid"],
    ["a prototype key as dataset", claim({ dataset: "toString" }), "claim_invalid"],
    ["a url dataset (no rows at load)", claim({ dataset: "u", value: 99 }), undefined],
    ["a url dataset, unknown field", claim({ dataset: "u", field: "nope" }), "claim_invalid"],
  ];

  test.each(CASES)("%s", (_name, c, code) => {
    const input = doc([insight([c])]);
    expect(verdict(input)).toBe(true);
    if (code === undefined) expect(parse(input, true).diagnostics).toEqual([]);
    else expectSemantic(input, code);
  });

  test("the message tells no row from several rows", () => {
    const message = (region: string) =>
      parse(doc([insight([claim({ where: { region } })])])).diagnostics[0]?.message;
    expect(message("south")).toContain("No row");
    expect(message("west")).toContain("2 rows");
  });

  test("the diagnostic names the claim and nothing changes", () => {
    const claims = [claim(), claim({ value: 2 })];
    const r = parse(doc([insight(claims)]));
    expect(r.diagnostics[0]?.path).toEqual(["root", "children", 0, "props", "claims", 1]);
    expect(r.diagnostics[0]?.blockId).toBe("i");
    expect(propsOf(r, "i").claims).toEqual(claims);
  });

  test("a ref dataset is claim_unverifiable, a warning in both modes", () => {
    const input = doc([insight([claim({ dataset: "r" })])]);
    expect(verdict(input)).toBe(true);
    for (const strict of [false, true])
      expect(seen(parse(input, strict))).toEqual([["claim_unverifiable", "warning", "semantic"]]);
  });

  test("a __proto__ column: in the rows, in where and as field", () => {
    const columns = [
      { key: "__proto__", type: "number" },
      { key: "sales", type: "number" },
    ];
    const datasets = {
      d: { type: "inline", columns, rows: JSON.parse('[{"__proto__": 1, "sales": 2}]') },
    };
    const where = JSON.parse('{"__proto__": 1}');
    const ok = doc([insight([claim({ where, value: 2 }), claim({ where, field: "__proto__" })])], {
      datasets,
    });
    expect(verdict(ok)).toBe(true);
    expect(parse(ok, true).diagnostics).toEqual([]);
    const other = JSON.parse('{"__proto__": 9}');
    expect(
      parse(doc([insight([claim({ where: other })])], { datasets })).diagnostics.map((d) => d.code),
    ).toEqual(["claim_row_not_found"]);
  });

  test.each<[string, unknown]>([
    ["51 claims", Array.from({ length: 51 }, () => claim())],
    ["a claim without value", [claim(), { dataset: "d", where: { code: 3 }, field: "sales" }]],
    ["a string value", [claim({ value: "1" })]],
    ["a negative tolerance", [claim({ tolerance: -1 })]],
    ["an empty where", [claim({ where: {} })]],
    [
      "11 where entries",
      [claim({ where: Object.fromEntries("abcdefghijk".split("").map((k) => [k, 1])) })],
    ],
    ["an object in where", [claim({ where: { region: {} } })]],
    ["a __proto__ object in where", [claim({ where: JSON.parse('{"__proto__": {}}') })]],
    ["an empty text", [claim({ text: "" })]],
    ["claims that are not an array", {}],
  ])("%s costs only the claims", (_name, claims) => {
    const input = doc([insight(claims)]);
    expect(verdict(input)).toBe(false);
    const r = parse(input);
    expect(r.diagnostics.map((d) => [d.code, d.severity, d.path])).toEqual([
      ["field_dropped", "warning", ["root", "children", 0, "props", "claims"]],
    ]);
    expect(propsOf(r, "i")).toEqual({ summary: "s" });
  });

  test("50 claims are accepted", () => {
    const input = doc([insight(Array.from({ length: 50 }, () => claim()))]);
    expect(verdict(input)).toBe(true);
    expect(parse(input, true).diagnostics).toEqual([]);
  });

  test("an unknown key of a claim is ignored", () => {
    const r = parse(doc([insight([claim({ extra: 1 })])]));
    expect(r.diagnostics.map((d) => d.code)).toEqual(["unknown_key"]);
    expect(propsOf(r, "i").claims).toEqual([claim()]);
  });

  test("checkClaims compares a url dataset once its rows are given", () => {
    const r = parse(doc([insight([claim({ dataset: "u", value: 99 })])]));
    if (!r.success) throw new Error("fatal");
    expect(checkClaims(r.document)).toEqual([]);
    expect(checkClaims(r.document, { u: [{ region: "east", sales: 99 }] })).toEqual([]);
    expect(
      checkClaims(r.document, { u: [{ region: "east", sales: 1 }] }).map((d) => [
        d.code,
        d.severity,
        d.blockId,
      ]),
    ).toEqual([["claim_mismatch", "warning", "i"]]);
    // A key of the rows object that is only on the prototype is no rows.
    const proto = parse(
      doc([insight([claim({ dataset: "toString" })])], { datasets: { toString: URL_DS } }),
    );
    if (!proto.success) throw new Error("fatal");
    expect(checkClaims(proto.document, {})).toEqual([]);
  });

  test("checkClaims reads insights inside containers", () => {
    const stack = { id: "st", type: "stack", children: [insight([claim({ value: 2 })])] };
    const r = parse(doc([stack]));
    expect(r.diagnostics.map((d) => d.path)).toEqual([
      ["root", "children", 0, "children", 0, "props", "claims", 0],
    ]);
  });

  test("claims are not part of insightSchema", () => {
    const r = safeParseDocument(doc([insight([claim()])]));
    expect(r.success).toBe(true);
  });
});

// The shared samples are pending until the renderer draws them, so they are checked here by name.
describe("M6 samples", () => {
  const ROOT = join(import.meta.dir, "../../../samples");
  const load = (name: string) => JSON.parse(readFileSync(join(ROOT, `${name}.json`), "utf8"));

  test.each(["clean/m6-repeat", "clean/m6-repeat-ref", "clean/m6-claims"])(
    "%s: no diagnostics",
    (name) => {
      const input = load(name);
      expect(input.minRenderer).toBe("0.6.0");
      expect(verdict(input)).toBe(true);
      for (const strict of [false, true]) expect(parse(input, strict).diagnostics).toEqual([]);
    },
  );

  test.each<[string, Diagnostic["code"], "error" | "warning"]>([
    ["compat/m6-repeat-invalid", "repeat_invalid", "error"],
    ["compat/filter-id-reserved", "filter_id_reserved", "error"],
    ["compat/m6-claim-mismatch", "claim_mismatch", "error"],
    ["compat/m6-claim-row-not-found", "claim_row_not_found", "error"],
    ["compat/m6-claim-invalid", "claim_invalid", "error"],
    ["compat/m6-claim-unverifiable", "claim_unverifiable", "warning"],
  ])("%s: only %s, strict severity %s", (name, code, strictSeverity) => {
    const input = load(name);
    expect(input.minRenderer).toBe("0.6.0");
    expect(verdict(input)).toBe(true);
    for (const strict of [false, true]) {
      const r = parse(input, strict);
      expect(r.diagnostics.length).toBeGreaterThan(0);
      for (const d of r.diagnostics)
        expect([d.code, d.severity]).toEqual([code, strict ? strictSeverity : "warning"]);
    }
    expect(parse(input).success).toBe(true);
  });
});

describe("claim tolerance and floating-point error", () => {
  const check = (cell: number, value: number, tolerance?: number) => {
    const datasets = {
      d: { type: "inline", columns: COLUMNS, rows: [{ region: "east", sales: cell }] },
    };
    const c = claim({ value, ...(tolerance === undefined ? {} : { tolerance }) });
    return parse(doc([insight([c])], { datasets })).diagnostics.map((d) => d.code);
  };

  test.each<[number, number, number | undefined]>([
    [1.1, 1.0, 0.1],
    [0.1005, 0.1, 0.0005],
    [0.1 + 0.2, 0.3, undefined],
  ])("%p matches %p with tolerance %p", (cell, value, tolerance) => {
    expect(check(cell, value, tolerance)).toEqual([]);
  });

  test.each<[number, number, number]>([
    [1.11, 1.0, 0.1],
    [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER - 1, 0],
    [1_000_000_000_000_001, 1_000_000_000_000_000, 0.5],
    [1_000_000_000_000_000.5, 1_000_000_000_000_000, 0],
  ])("%p does not match %p with tolerance %p", (cell, value, tolerance) => {
    expect(check(cell, value, tolerance)).toEqual(["claim_mismatch"]);
  });
});

describe("an unregistered custom template does not hide the repeat's own problems", () => {
  const custom = { id: "x", type: "custom", name: "gauge" };
  const codes = (r: Result) => r.diagnostics.map((d) => d.code);

  test.each<[string, object, Diagnostic["code"]]>([
    ["by is not a column", repeat({ template: custom, by: "nope" }), "repeat_invalid"],
    ["a value of the wrong type", repeat({ template: custom, values: [3] }), "repeat_invalid"],
    ["ref without values", repeat({ template: custom }, { dataset: "r" }), "repeat_invalid"],
    [
      "a custom template on ref",
      repeat({ template: custom, values: ["east"] }, { dataset: "r" }),
      "repeat_invalid",
    ],
    ["a missing dataset", repeat({ template: custom }, { dataset: "nope" }), "dataset_missing"],
  ])("%s", (_name, block, code) => {
    for (const strict of [false, true]) {
      const r = parse(doc([block]), strict);
      expect(codes(r)).toEqual(["unknown_custom_block", code]);
      expect(r.diagnostics[1]?.blockId).toBe("rp");
      const node = nodeOf(r, "rp");
      expect(node.status === "invalid" && node.reason).toBe("unknown_custom_block");
    }
    expect(parse(doc([block]), true).diagnostics[1]?.severity).toBe("error");
  });

  test("a correct repeat still reports only unknown_custom_block", () => {
    const r = parse(doc([repeat({ template: custom })]), true);
    expect(codes(r)).toEqual(["unknown_custom_block"]);
    expect(statusOf(r, "rp")).toBe("invalid");
  });
});

describe("a repeat template is not a nesting level", () => {
  function atDepth(depth: number, block: object) {
    let node = block;
    for (let i = depth - 1; i > 0; i--) node = { id: `g${i}`, type: "grid", children: [node] };
    return doc([node]);
  }
  const chart = { ...chartTemplate(), dataset: "d" };

  test("at depth 32 a repeat is accepted like a chart", () => {
    for (const block of [chart, repeat({ template: chartTemplate() })])
      expect(parse(atDepth(32, block), true).diagnostics).toEqual([]);
  });

  test("at depth 33 a repeat is refused like a chart", () => {
    for (const block of [chart, repeat({ template: chartTemplate() })]) {
      const r = parse(atDepth(33, block));
      expect(r.diagnostics.map((d) => d.code)).toEqual(["block_invalid"]);
      expect(r.diagnostics[0]?.message).toContain("nested");
    }
  });
});

test("claims of an edited insight are not compared until the original is restored", () => {
  const input = doc([insight([claim({ value: 2 })])]);
  const codes = (d: unknown) => parse(d, true).diagnostics.map((x) => x.code);
  expect(codes(input)).toEqual(["claim_mismatch"]);
  const edited = applyBlockEdit(input, {
    op: "edit",
    blockId: "i",
    insight: { summary: "rewritten", highlights: [], concerns: [] },
  });
  if (!edited.ok) throw new Error(edited.reason);
  expect(codes(edited.document)).toEqual([]);
  const restored = applyBlockEdit(edited.document, { op: "restoreOriginal", blockId: "i" });
  if (!restored.ok) throw new Error(restored.reason);
  expect(codes(restored.document)).toEqual(["claim_mismatch"]);
});

test.each(["2026/01/01", "last month", "2026-13-01"])(
  "a date column refuses the value %p",
  (value) => {
    expectSemantic(doc([repeat({ by: "day", values: [value] })]), "repeat_invalid");
  },
);

describe("a transform on the repeat itself", () => {
  const transform = { filter: [{ field: "region", op: "ne", value: "east" }] };

  test.each([false, true])("is reported and not used (strict: %p)", (strict) => {
    const r = parse(doc([repeat({}, { transform })]), strict);
    expect(seen(r)).toEqual([["transform_invalid", strict ? "error" : "warning", "semantic"]]);
    expect(r.diagnostics[0]?.path).toEqual(["root", "children", 0, "transform"]);
    expect(r.diagnostics[0]?.message).toContain("template");
  });

  test("is dropped without failing the repeat", () => {
    const node = nodeOf(parse(doc([repeat({}, { transform })])), "rp");
    expect(node?.status).toBe("ok");
    expect(node?.status === "ok" && "transform" in node.block).toBe(false);
  });

  test("is kept on the template", () => {
    const r = parse(doc([repeat({ template: chartTemplate({}, { transform }) })]), true);
    expect(r.diagnostics).toEqual([]);
    expect(
      propsOf(parse(doc([repeat({ template: chartTemplate({}, { transform }) })])), "rp").template,
    ).toMatchObject({ transform });
  });
});
