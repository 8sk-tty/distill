import { describe, expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import {
  CONTAINER_TYPES,
  documentSchema,
  ROOT_TYPES,
  safeParseDocument,
  toJSONSchema,
  type BlockNode,
  type Diagnostic,
  type DiagnosticCode,
  type DistillDocument,
  type FilterValue,
} from "../src/index.ts";
import { loadFixture, type FixtureCategory } from "./helpers.ts";

// ADR 0002 section D. Per-field valid and invalid documents live in the fixtures; this file covers
// what a single fixture cannot show.

const md = (id: string) => ({ id, type: "markdown", props: { content: "ok" } });
const doc = (extra: Record<string, unknown> = {}) => ({
  version: "1",
  meta: { title: "t" },
  root: { id: "root", type: "grid", children: [] as unknown[] },
  ...extra,
});
const withChild = (child: unknown, extra: Record<string, unknown> = {}) =>
  doc({ root: { id: "root", type: "grid", children: [child] }, ...extra });

function parse(input: unknown, strict = false) {
  const r = safeParseDocument(input, { strict });
  if (!r.success) throw new Error(JSON.stringify(r.diagnostics));
  return r;
}
const codes = (input: unknown) => parse(input).diagnostics.map((d) => d.code);

function flatten(node: BlockNode, out: BlockNode[] = []): BlockNode[] {
  out.push(node);
  if (node.status === "ok") for (const c of node.children) flatten(c, out);
  return out;
}
const okIds = (input: unknown) =>
  flatten(parse(input).document.root).flatMap((n) => (n.status === "ok" ? [n.block.id] : []));

describe("v0.2 diagnostics: warning in tolerant mode, error in strict mode", () => {
  type Case = [
    FixtureCategory,
    string,
    DiagnosticCode,
    Diagnostic["category"],
    (string | number)[],
  ];
  const cases: Case[] = [
    ["semantic", "period-reversed", "period_invalid", "semantic", ["meta", "period"]],
    ["semantic", "filter-duplicate-id", "filter_duplicate_id", "semantic", ["filters", 0, "id"]],
    [
      "semantic",
      "filter-binding-column-missing",
      "filter_binding_invalid",
      "semantic",
      ["filters", 0, "bindings", 0],
    ],
    [
      "semantic",
      "filter-default-not-in-options",
      "filter_default_invalid",
      "semantic",
      ["filters", 0, "defaultValue"],
    ],
    [
      "semantic",
      "filter-default-shape-mismatch",
      "filter_default_invalid",
      "semantic",
      ["filters", 0, "defaultValue"],
    ],
    [
      "invalid",
      "filter-default-number",
      "filter_default_invalid",
      "structural",
      ["filters", 0, "defaultValue"],
    ],
    [
      "semantic",
      "table-total-row-unknown-column",
      "column_not_found",
      "semantic",
      ["root", "children", 0, "props", "totalRow", "values", "nope"],
    ],
  ];
  for (const [category, name, code, kind, path] of cases) {
    test(`${name}: ${code}`, () => {
      const input = loadFixture(category, name);
      for (const strict of [false, true]) {
        const { diagnostics } = parse(input, strict);
        expect(diagnostics[0]?.path).toEqual(path);
        const severity: Diagnostic["severity"] = strict ? "error" : "warning";
        expect(
          diagnostics.map((d) => ({ code: d.code, severity: d.severity, category: d.category })),
        ).toEqual(diagnostics.map(() => ({ code, severity, category: kind })));
      }
    });
  }

  test("every filter that shares an id is reported and dropped", () => {
    const search = { id: "dup", type: "search", bindings: [] };
    const r = parse(doc({ filters: [search, search, search] }));
    expect(r.diagnostics.map((d) => d.path)).toEqual([
      ["filters", 0, "id"],
      ["filters", 1, "id"],
      ["filters", 2, "id"],
    ]);
    expect(r.document.filters).toEqual([]);
  });
});

describe("meta.period", () => {
  const period = (from: string, to: string) => doc({ meta: { title: "t", period: { from, to } } });

  test("both ends are inclusive, so a single day is a period", () => {
    expect(codes(period("2026-01-01", "2026-01-01"))).toEqual([]);
  });

  test("a leap day exists only in a leap year", () => {
    expect(codes(period("2028-02-29", "2028-03-01"))).toEqual([]);
    expect(codes(period("2026-02-29", "2026-03-01"))).toEqual(["period_invalid"]);
  });
});

describe("meta.author and meta.confidentiality characters", () => {
  const zod = documentSchema();
  const validate = new Ajv2020({ validateFormats: false }).compile(toJSONSchema());
  const forbidden = [
    0x00, 0x09, 0x0a, 0x0d, 0x1f, 0x7f, 0x80, 0x9f, 0x061c, 0x200e, 0x200f, 0x2028, 0x2029, 0x202a,
    0x202e, 0x2066, 0x2069,
  ];
  // The neighbours of each forbidden range, a zero-width joiner and two astral characters.
  const allowed = [
    0x20, 0x7e, 0xa0, 0x061b, 0x061d, 0x200d, 0x2010, 0x2027, 0x202f, 0x2065, 0x206a, 0x20bb7,
    0x1f600,
  ];

  for (const field of ["author", "confidentiality"]) {
    const check = (codePoint: number, expected: boolean) => {
      const input = doc({ meta: { title: "t", [field]: `a${String.fromCodePoint(codePoint)}b` } });
      expect({
        codePoint: codePoint.toString(16),
        zod: zod.safeParse(input).success,
        ajv: validate(input),
        tolerant: Object.hasOwn(parse(input).document.meta, field),
      }).toEqual({
        codePoint: codePoint.toString(16),
        zod: expected,
        ajv: expected,
        tolerant: expected,
      });
    };

    test(`${field}: rejects control, line-break and bidi characters`, () => {
      for (const c of forbidden) check(c, false);
    });
    test(`${field}: accepts other characters`, () => {
      for (const c of allowed) check(c, true);
    });
  }

  test("the published JSON Schema carries the limits", () => {
    const meta = (toJSONSchema() as { properties: { meta: { properties: object } } }).properties
      .meta.properties;
    for (const field of ["author", "confidentiality"]) {
      expect(meta).toHaveProperty([field, "minLength"], 1);
      expect(meta).toHaveProperty([field, "maxLength"], 100);
      expect(meta).toHaveProperty([field, "pattern"]);
    }
  });
});

describe("stack, section and page_break", () => {
  test("the public entry tells the blocks that hold children from the possible roots", () => {
    expect([...CONTAINER_TYPES]).toEqual(["grid", "switch", "stack", "section"]);
    expect([...ROOT_TYPES]).toEqual(["grid", "switch"]);
  });

  for (const type of ["stack", "section"]) {
    test(`${type} at the root is root_not_container in both modes`, () => {
      const input = doc({ root: { id: "root", type, children: [md("c")] } });
      for (const strict of [false, true]) {
        const r = parse(input, strict);
        expect(r.diagnostics.map((d) => [d.code, d.severity])).toEqual([
          ["root_not_container", "error"],
        ]);
        expect(r.diagnostics[0]?.message).toContain("grid or switch");
        expect(r.document.root.status).toBe("invalid");
      }
    });

    test(`${type} drops its own invalid field and keeps its children`, () => {
      const input = withChild({
        id: "c",
        type,
        title: 5,
        layout: { colSpan: 0 },
        children: [md("x")],
      });
      expect(codes(input)).toEqual(["field_dropped", "field_dropped"]);
      expect(okIds(input)).toEqual(["root", "c", "x"]);
    });

    test(`${type} is not replaced for a semantic problem of its own`, () => {
      const input = withChild({ id: "c", type, dataset: "nope", children: [md("x")] });
      expect(codes(input)).toEqual(["dataset_missing"]);
      expect(okIds(input)).toEqual(["root", "c", "x"]);
    });
  }

  test("nesting to depth 6 is read in full", () => {
    const r = parse(loadFixture("valid", "nesting-depth-6"), true);
    expect(r.diagnostics).toEqual([]);
    expect(flatten(r.document.root).map((n) => n.status === "ok" && n.block.id)).toEqual([
      "root",
      "d1",
      "d2",
      "d3",
      "d4",
      "d5",
      "d6",
      "leaf",
    ]);
  });

  test("the nesting limit is the same for grid, stack and section", () => {
    const readable = (type: string) => {
      let node: unknown = md("leaf");
      for (let i = 40; i > 0; i--) node = { id: `n${i}`, type, children: [node] };
      const r = parse(withChild(node));
      expect(r.diagnostics.map((d) => d.code)).toEqual(["block_invalid"]);
      return okIds(withChild(node)).length;
    };
    expect(readable("stack")).toBe(readable("grid"));
    expect(readable("section")).toBe(readable("grid"));
  });

  test("the authoring types allow the new blocks below the root only", () => {
    const authored: DistillDocument = {
      version: "1",
      meta: {
        title: "t",
        period: { from: "2026-01-01", to: "2026-01-31" },
        author: "a",
        confidentiality: "c",
      },
      report: { cover: true, pageNumbers: false },
      root: {
        id: "root",
        type: "grid",
        children: [
          {
            id: "se",
            type: "section",
            props: { numbered: false },
            children: [
              {
                id: "st",
                type: "stack",
                props: { direction: "vertical", gap: "none", align: "stretch" },
                children: [{ id: "pb", type: "page_break" }],
              },
            ],
          },
        ],
      },
    };
    expect(documentSchema().safeParse(authored).success).toBe(true);

    const wrong: DistillDocument = {
      version: "1",
      meta: { title: "t" },
      // @ts-expect-error the root is a grid or a switch
      root: { id: "root", type: "stack", children: [] },
    };
    expect(documentSchema().safeParse(wrong).success).toBe(false);
  });
});

describe("filters", () => {
  const columns = [
    { key: "name", type: "string" },
    { key: "n", type: "number" },
    { key: "day", type: "date" },
  ];
  const datasets = {
    d: { type: "inline", columns, rows: [] },
    r: { type: "ref", sourceKey: "k", columns },
  };
  const one = (filter: Record<string, unknown>) =>
    doc({
      datasets,
      filters: [
        { id: "f", type: "select", bindings: [{ dataset: "d", field: "name" }], ...filter },
      ],
    });
  const bindTo = (dataset: string, field: string) => [{ dataset, field }];
  const defaultOf = (input: unknown) => parse(input).document.filters[0]?.defaultValue;

  test("options on a number column follow the JSON number grammar", () => {
    const check = (option: string) => codes(one({ options: [option], bindings: bindTo("d", "n") }));
    for (const ok of ["0", "-0", "10", "-1.5", "1.5e-3", "1E+3"])
      expect([ok, check(ok)]).toEqual([ok, []]);
    for (const bad of ["", " 1", "1 ", "0x10", "01", "+1", "1.", ".5", "Infinity", "NaN", "1e999"])
      expect([bad, check(bad)]).toEqual([bad, ["filter_binding_invalid"]]);
  });

  test("an empty options list counts as no options", () => {
    expect(codes(one({ options: [], bindings: bindTo("r", "name") }))).toEqual([
      "filter_binding_invalid",
    ]);
    expect(codes(one({ options: [], defaultValue: "anything" }))).toEqual([]);
  });

  test("options can be derived when any usable binding is inline", () => {
    const bindings = [...bindTo("r", "name"), ...bindTo("d", "name")];
    expect(codes(one({ bindings }))).toEqual([]);
  });

  test("an inline binding that is itself invalid does not provide options", () => {
    const bindings = [...bindTo("d", "day"), ...bindTo("r", "name")];
    const r = parse(one({ bindings }));
    expect(r.diagnostics.map((d) => d.code)).toEqual([
      "filter_binding_invalid",
      "filter_binding_invalid",
    ]);
    expect(r.document.filters).toEqual([]);
  });

  test("a binding to an unusable dataset is removed", () => {
    const input = {
      ...one({ type: "search", bindings: bindTo("broken", "name") }),
      datasets: { broken: { type: "inline", columns: "no", rows: [] } },
    };
    expect(codes(input)).toContain("filter_binding_invalid");
    expect(parse(input).document.filters).toEqual([]);
  });

  test("search needs a string column and date_range a date or datetime column", () => {
    expect(codes(one({ type: "search", bindings: bindTo("d", "n") }))).toEqual([
      "filter_binding_invalid",
    ]);
    expect(codes(one({ type: "date_range", bindings: bindTo("d", "n") }))).toEqual([
      "filter_binding_invalid",
    ]);
  });

  test("names inherited from Object.prototype are neither datasets nor columns", () => {
    for (const bindings of [bindTo("toString", "name"), bindTo("d", "constructor")])
      expect(codes(one({ type: "search", bindings }))).toEqual(["filter_binding_invalid"]);
  });

  test("filter ids may be any string, including prototype names", () => {
    const filters = ["__proto__", "constructor", "toString"].map((id) => ({
      id,
      type: "search",
      bindings: [],
    }));
    const r = parse(doc({ filters }));
    expect(r.diagnostics).toEqual([]);
    expect(r.document.filters.map((f) => f.id)).toEqual(["__proto__", "constructor", "toString"]);
  });

  test("each shape of FilterValue is kept for the matching type", () => {
    const cases: [string, FilterValue, string][] = [
      ["select", "a", "name"],
      ["multi_select", ["a", "b"], "name"],
      ["search", "a", "name"],
      ["date_range", { from: "2026-01-01", to: "2026-01-01" }, "day"],
      ["date_range", {}, "day"],
    ];
    for (const [type, defaultValue, field] of cases) {
      const input = one({ type, defaultValue, bindings: bindTo("d", field) });
      expect(codes(input)).toEqual([]);
      expect(defaultOf(input)).toEqual(defaultValue);
    }
  });

  test("a filter that is dropped does not also report its default", () => {
    const input = doc({ datasets, filters: [{ id: "f", type: "select", defaultValue: 5 }] });
    expect(codes(input)).toEqual(["filter_invalid"]);
  });

  test("a filter dropped for a duplicate id does not report its default", () => {
    const filter = { id: "f", type: "select", bindings: bindTo("d", "name") };
    const input = doc({ datasets, filters: [{ ...filter, defaultValue: 5 }, filter] });
    expect(codes(input)).toEqual(["filter_duplicate_id", "filter_duplicate_id"]);
    expect(parse(input).document.filters).toEqual([]);
  });

  test("a filter dropped for losing every binding does not report its default", () => {
    const input = one({ defaultValue: 5, bindings: bindTo("missing", "name") });
    expect(codes(input)).toEqual(["filter_binding_invalid"]);
    expect(parse(input).document.filters).toEqual([]);
  });

  test("a filter that is kept reports its malformed default once", () => {
    const input = one({ defaultValue: 5 });
    expect(codes(input)).toEqual(["filter_default_invalid"]);
    expect(parse(input).document.filters).toHaveLength(1);
    expect(defaultOf(input)).toBeUndefined();
  });

  test("a default of another type's shape is removed", () => {
    const cases: [string, FilterValue, string][] = [
      ["select", { from: "2026-01-01" }, "name"],
      ["multi_select", "a", "name"],
      ["search", ["a"], "name"],
      ["date_range", "2026-01-01", "day"],
    ];
    for (const [type, defaultValue, field] of cases) {
      const input = one({ type, defaultValue, bindings: bindTo("d", field) });
      expect(codes(input)).toEqual(["filter_default_invalid"]);
      expect(defaultOf(input)).toBeUndefined();
    }
  });

  test("a search default has the limit of the search box: 200 characters", () => {
    const search = (defaultValue: string) =>
      one({ type: "search", defaultValue, bindings: bindTo("d", "name") });
    // Characters, not UTF-16 units.
    for (const text of ["a".repeat(200), "𠮷".repeat(200)]) {
      expect(codes(search(text))).toEqual([]);
      expect(defaultOf(search(text))).toBe(text);
    }
    for (const text of ["a".repeat(201), "𠮷".repeat(201)]) {
      expect(codes(search(text))).toEqual(["filter_default_invalid"]);
      expect(defaultOf(search(text))).toBeUndefined();
    }
  });

  test("a date_range default needs real YYYY-MM-DD dates in order", () => {
    for (const defaultValue of [
      { from: "2026/01/01" },
      { to: "2026-13-01" },
      { from: "2026-02-01", to: "2026-01-01" },
    ]) {
      const input = one({ type: "date_range", defaultValue, bindings: bindTo("d", "day") });
      expect(codes(input)).toEqual(["filter_default_invalid"]);
      expect(defaultOf(input)).toBeUndefined();
    }
  });

  test("an empty value is not checked against the options", () => {
    expect(codes(one({ options: ["a"], defaultValue: "" }))).toEqual([]);
    expect(codes(one({ type: "multi_select", options: ["a"], defaultValue: [] }))).toEqual([]);
  });

  test("options do not restrict a search default", () => {
    expect(codes(one({ type: "search", options: ["a"], defaultValue: "zzz" }))).toEqual([]);
  });

  test("a filter that is broken in another way is still filter_invalid", () => {
    expect(codes(one({ type: "nope", defaultValue: 5 }))).toContain("filter_invalid");
    expect(parse(one({ type: "nope", defaultValue: 5 })).document.filters).toEqual([]);
  });
});

describe("table totalRow", () => {
  test("a column called __proto__ keeps its total", () => {
    // JSON.parse defines "__proto__" as an own property; an object literal would not.
    const input = JSON.parse(`{
      "version": "1",
      "meta": { "title": "t" },
      "datasets": { "d": { "type": "inline", "rows": [],
        "columns": [{ "key": "__proto__", "type": "number" }] } },
      "root": { "id": "root", "type": "grid", "children": [
        { "id": "t", "type": "table", "dataset": "d",
          "props": { "totalRow": { "values": { "__proto__": 5 } } } } ] }
    }`) as unknown;
    for (const strict of [false, true]) {
      const r = parse(input, strict);
      expect(r.diagnostics).toEqual([]);
      const t = flatten(r.document.root)[1];
      if (t?.status !== "ok" || t.block.type !== "table") throw new Error("table not ok");
      const values = t.block.props?.totalRow?.values ?? {};
      expect(Object.keys(values)).toEqual(["__proto__"]);
      expect(Object.getOwnPropertyDescriptor(values, "__proto__")?.value).toBe(5);
      expect(Object.getPrototypeOf(values)).toBe(Object.prototype);
    }
  });

  test("a column called __proto__ keeps its groupBy subtotal", () => {
    const input = JSON.parse(`{
      "version": "1",
      "meta": { "title": "t" },
      "datasets": { "d": { "type": "inline", "rows": [],
        "columns": [{ "key": "region", "type": "string" }, { "key": "__proto__", "type": "number" },
          { "key": "other", "type": "number" }] } },
      "root": { "id": "root", "type": "grid", "children": [
        { "id": "t", "type": "table", "dataset": "d",
          "props": { "groupBy": { "field": "region", "subtotals": [
            { "group": "east", "values": { "__proto__": 5 } },
            { "group": "west", "values": { "__proto__": 7, "other": 1 } } ] } } } ] }
    }`) as unknown;
    for (const strict of [false, true]) {
      const r = parse(input, strict);
      const t = flatten(r.document.root)[1];
      if (t?.status !== "ok" || t.block.type !== "table") throw new Error("table not ok");
      const subtotals = t.block.props?.groupBy?.subtotals ?? [];
      expect(subtotals.map((s) => Object.keys(s.values))).toEqual([
        ["__proto__"],
        ["__proto__", "other"],
      ]);
      expect(
        subtotals.map((s) => Object.getOwnPropertyDescriptor(s.values, "__proto__")?.value),
      ).toEqual([5, 7]);
      expect(subtotals.map((s) => Object.getPrototypeOf(s.values))).toEqual([
        Object.prototype,
        Object.prototype,
      ]);
      expect(r.diagnostics.map((d) => d.code)).not.toContain("field_dropped");
    }
  });

  test("an invalid __proto__ subtotal value is dropped and reported", () => {
    const input = JSON.parse(`{
      "version": "1",
      "meta": { "title": "t" },
      "datasets": { "d": { "type": "inline", "rows": [],
        "columns": [{ "key": "region", "type": "string" }] } },
      "root": { "id": "root", "type": "grid", "children": [
        { "id": "t", "type": "table", "dataset": "d",
          "props": { "groupBy": { "field": "region", "subtotals": [
            { "group": "east", "values": { "__proto__": true } } ] } } } ] }
    }`) as unknown;
    const r = parse(input);
    const t = flatten(r.document.root)[1];
    if (t?.status !== "ok" || t.block.type !== "table") throw new Error("table not ok");
    expect(t.block.props?.groupBy?.subtotals?.[0]?.values).toEqual({});
    expect(r.diagnostics.map((d) => [d.code, d.path])).toEqual([
      [
        "field_dropped",
        ["root", "children", 0, "props", "groupBy", "subtotals", 0, "values", "__proto__"],
      ],
    ]);
  });
});

describe("report", () => {
  test("is exposed on the parsed document only when written", () => {
    expect(parse(doc()).document).not.toHaveProperty("report");
    const report = { cover: false, pageNumbers: false };
    expect(parse(doc({ report }), true).document.report).toEqual(report);
  });
});

describe("fallback nodes keep the raw `props.numbered`", () => {
  const section = (extra: Record<string, unknown>) => ({
    id: "s",
    type: "section",
    title: "S",
    children: [],
    ...extra,
  });
  const fallbacks = (...children: unknown[]) =>
    flatten(parse(doc({ root: { id: "root", type: "grid", children } })).document.root).flatMap(
      (n) => (n.status === "invalid" ? [n] : []),
    );

  // A non-array `children` fails the block itself; a repeated id replaces a block that parsed.
  const broken = (props: unknown) => fallbacks(section({ props, children: 5 }));
  const duplicated = (props: unknown) => fallbacks(section({ props }), section({ props }));

  test.each([
    ["a block that fails to parse", broken, 1],
    ["a duplicate id", duplicated, 2],
  ])("%s keeps a boolean", (_name, nodes, count) => {
    for (const numbered of [false, true])
      expect(nodes({ numbered }).map((n) => n.numbered)).toEqual(Array(count).fill(numbered));
  });

  test.each([
    ['the string "false"', { numbered: "false" }],
    ["no `numbered`", {}],
    ["no props", undefined],
    ["props that are not an object", "numbered"],
  ])("nothing is kept for %s", (_name, props) => {
    const [node] = broken(props);
    expect(node).toBeDefined();
    expect(node).not.toHaveProperty("numbered");
  });
});
