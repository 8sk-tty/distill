// m5.md §3.2 (the truth table of `when`), the source chart rule of §3.1 and the inline-row rules the
// renderer and `getInitialQueries` share.
import { describe, expect, test } from "bun:test";
import { safeParseDocument, type FilterValue, type WhenCondition } from "../src/index.ts";
import { evaluateWhen, resolveDatasetFilters, visibleNodes } from "../src/internal.ts";

const when = (op: WhenCondition["op"], value?: string | string[]): WhenCondition[] => [
  { filter: "f", op, ...(value === undefined ? {} : { value }) },
];
const run = (conditions: WhenCondition[], value?: FilterValue) =>
  evaluateWhen(conditions, value === undefined ? {} : { f: value });

describe("when: truth table", () => {
  // state: none, empty, a value
  const cases: [
    string,
    WhenCondition[],
    FilterValue | undefined,
    FilterValue,
    FilterValue,
    boolean[],
  ][] = [
    ["select set", when("set"), undefined, "", "a", [false, false, true]],
    ["select unset", when("unset"), undefined, "", "a", [true, true, false]],
    ["select eq", when("eq", "a"), undefined, "", "a", [false, false, true]],
    ["select in", when("in", ["a", "b"]), undefined, "", "b", [false, false, true]],
    ["multi set", when("set"), undefined, [], ["a"], [false, false, true]],
    ["multi unset", when("unset"), undefined, [], ["a"], [true, true, false]],
    ["multi eq", when("eq", "a"), undefined, [], ["b", "a"], [false, false, true]],
    ["multi in", when("in", ["a", "z"]), undefined, [], ["b", "a"], [false, false, true]],
    ["range set", when("set"), undefined, {}, { from: "2026-01-01" }, [false, false, true]],
    ["range unset", when("unset"), undefined, {}, { to: "2026-01-01" }, [true, true, false]],
    ["search set", when("set"), undefined, "", "x", [false, false, true]],
    ["search unset", when("unset"), undefined, "", "x", [true, true, false]],
  ];
  test.each(cases)("%s", (_name, conditions, none, empty, value, expected) => {
    expect([none, empty, value].map((v) => run(conditions, v))).toEqual(expected);
  });

  test("a value that is not asked for does not match", () => {
    expect(run(when("eq", "a"), "b")).toBe(false);
    expect(run(when("eq", "a"), ["b"])).toBe(false);
    expect(run(when("in", ["a"]), "b")).toBe(false);
    expect(run(when("in", ["a"]), ["b"])).toBe(false);
  });

  test("every condition must hold", () => {
    const both = [when("set")[0]!, { filter: "g", op: "unset" as const }];
    expect(evaluateWhen(both, { f: "a" })).toBe(true);
    expect(evaluateWhen(both, { f: "a", g: "b" })).toBe(false);
  });

  test("a filter id named like an object member has no value", () => {
    expect(evaluateWhen([{ filter: "toString", op: "set" }], {})).toBe(false);
  });
});

const columns = [
  { key: "region", label: "Region", type: "string" },
  { key: "__proto__", label: "Proto", type: "string" },
];
const inlineDoc = (children: unknown[]) => ({
  version: "1",
  meta: { title: "t", locale: "en-US" },
  datasets: {
    sales: {
      type: "inline",
      columns,
      rows: [JSON.parse('{"region":"East","__proto__":"mine"}')],
    },
  },
  filters: [
    {
      id: "region",
      type: "select",
      label: "Region",
      bindings: [{ dataset: "sales", field: "region" }],
    },
  ],
  root: { id: "root", type: "grid", children },
});

describe("a fallback block ignores `when` and `visibility`", () => {
  test("it stays, while a valid block with the same condition is removed", () => {
    const condition = [{ filter: "region", op: "set" }];
    const parsed = safeParseDocument(
      inlineDoc([
        { id: "bad", type: "markdown", when: condition, visibility: ["print"], props: {} },
        { id: "good", type: "markdown", when: condition, props: { content: "x" } },
      ]),
    );
    if (!parsed.success) throw new Error("parse failed");
    const root = parsed.document.root;
    if (root.status !== "ok") throw new Error("root invalid");
    expect(root.children.map((n) => n.status)).toEqual(["invalid", "ok"]);
    expect(visibleNodes(root.children, "dashboard", "wide", {}).map((n) => n.path)).toEqual([
      root.children[0]!.path,
    ]);
    // without filter values `when` is not read: the renderer behaves as before
    expect(visibleNodes(root.children, "dashboard", "wide")).toHaveLength(2);
  });
});

describe("the source chart of a cross filter", () => {
  const parsed = safeParseDocument(inlineDoc([]));
  if (!parsed.success) throw new Error("parse failed");
  const state = { filters: { region: "East" }, switch: {}, sort: {} };

  test("its own filter is left out of its rows; other blocks keep it", () => {
    const context = { document: parsed.document, state };
    expect(resolveDatasetFilters("sales", context).map((f) => f.id)).toEqual(["region"]);
    expect(resolveDatasetFilters("sales", context, "region")).toEqual([]);
    expect(resolveDatasetFilters("sales", context, "other")).toHaveLength(1);
  });
});

describe("inline rows", () => {
  test("a column named __proto__ is kept, and no prototype is changed", () => {
    const parsed = safeParseDocument(inlineDoc([]));
    if (!parsed.success) throw new Error("parse failed");
    const dataset = parsed.document.datasets.sales;
    if (dataset?.status !== "ok" || dataset.dataset.type !== "inline") throw new Error("dataset");
    const [row] = dataset.dataset.rows;
    expect(Object.getOwnPropertyDescriptor(row, "__proto__")?.value).toBe("mine");
    expect(Object.getPrototypeOf(row)).toBe(Object.prototype);
    expect(({} as { region?: string }).region).toBeUndefined();
  });
});

describe("an invalid cell of a column named __proto__", () => {
  const run = (row: string, strict: boolean) => {
    const input = inlineDoc([]);
    input.datasets.sales.rows = [JSON.parse(row)];
    const parsed = safeParseDocument(input, { strict });
    const ok = parsed.success && parsed.document.datasets.sales?.status === "ok";
    // the same result for both once the column name is the same
    const text = JSON.stringify({ ok, diagnostics: parsed.diagnostics });
    return JSON.parse(text.replaceAll("__proto__", "region")) as { diagnostics: unknown[] };
  };

  test("is handled and reported like one of any other column", () => {
    for (const strict of [false, true]) {
      const proto = run('{"region":"East","__proto__":{}}', strict);
      expect(proto.diagnostics.length).toBeGreaterThan(0);
      expect(proto).toEqual(run('{"region":{},"__proto__":"mine"}', strict));
    }
  });
});
