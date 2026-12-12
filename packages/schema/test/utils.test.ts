import { describe, expect, test } from "bun:test";
import {
  compareSemver,
  DistillParseError,
  isCellValueValid,
  isSemver,
  parseDocument,
  safeParseDocument,
  sanitizeTableSort,
  toJSONSchema,
} from "../src/index.ts";
import { funnelBlock } from "./helpers.ts";

describe("semver", () => {
  test("validates", () => {
    expect(isSemver("0.1.0")).toBe(true);
    expect(isSemver("1.2.3-beta.1")).toBe(true);
    expect(isSemver("1.2")).toBe(false);
    expect(isSemver("v1.2.3")).toBe(false);
  });
  test("compares", () => {
    expect(compareSemver("0.1.5", "0.2.0")).toBe(-1);
    expect(compareSemver("1.0.0", "1.0.0")).toBe(0);
    expect(compareSemver("1.0.0", "1.0.0-rc.1")).toBe(1);
    expect(compareSemver("1.0.0-alpha", "1.0.0-alpha.1")).toBe(-1);
    expect(compareSemver("1.0.0-alpha.2", "1.0.0-alpha.10")).toBe(-1);
    expect(compareSemver("0.10.0", "0.9.9")).toBe(1);
  });
});

describe("isCellValueValid", () => {
  test("null is always a valid (missing) value", () => {
    for (const t of ["string", "number", "boolean", "date", "datetime"] as const)
      expect(isCellValueValid(t, null)).toBe(true);
  });
  test("checks each column type", () => {
    expect(isCellValueValid("number", 1.5)).toBe(true);
    expect(isCellValueValid("number", "1")).toBe(false);
    expect(isCellValueValid("string", "a")).toBe(true);
    expect(isCellValueValid("boolean", false)).toBe(true);
    expect(isCellValueValid("date", "2026-02-28")).toBe(true);
    expect(isCellValueValid("date", "2026-02-30")).toBe(false);
    expect(isCellValueValid("date", "2026-02-28T00:00:00Z")).toBe(false);
    expect(isCellValueValid("datetime", "2026-02-28T09:00:00+09:00")).toBe(true);
    expect(isCellValueValid("datetime", "2026-02-28T09:00:00")).toBe(false);
  });
});

describe("sanitizeTableSort", () => {
  test("drops unknown, duplicate and hidden fields", () => {
    const r = sanitizeTableSort(
      ["a", "b"],
      [
        { field: "a", dir: "asc" },
        { field: "a", dir: "desc" },
        { field: "zzz", dir: "asc" },
        { field: "b", dir: "desc" },
      ],
    );
    expect(r.sort).toEqual([
      { field: "a", dir: "asc" },
      { field: "b", dir: "desc" },
    ]);
    expect(r.removed).toEqual(["a", "zzz"]);
  });
});

describe("parseDocument", () => {
  test("returns the parsed document", () => {
    const doc = parseDocument({
      version: "1",
      meta: { title: "t" },
      root: { id: "root", type: "grid", children: [] },
    });
    expect(doc.meta.title).toBe("t");
    expect(doc.root.status).toBe("ok");
  });
  test("throws DistillParseError on fatal errors only", () => {
    expect(() => parseDocument({ version: "2" })).toThrow(DistillParseError);
    expect(() =>
      parseDocument({
        version: "1",
        meta: { title: "t" },
        root: { id: "root", type: "nope", children: [] },
      }),
    ).not.toThrow();
  });
});

describe("review regressions", () => {
  const base = (extra: Record<string, unknown>) => ({
    version: "1",
    meta: { title: "t" },
    ...extra,
  });
  const chart = (dataset: string) => ({
    id: "c",
    type: "chart",
    dataset,
    props: { chartType: "bar", x: "a", series: [{ field: "b" }] },
  });

  test("dataset names inherited from Object.prototype are not treated as defined", () => {
    for (const name of ["constructor", "toString", "__proto__"]) {
      const r = safeParseDocument(
        base({ datasets: {}, root: { id: "root", type: "grid", children: [chart(name)] } }),
      );
      expect(r.diagnostics.map((d) => d.code)).toEqual(["dataset_missing"]);
    }
  });

  test('a dataset whose key is "__proto__" is kept', () => {
    const input = JSON.parse(
      '{"version":"1","meta":{"title":"t"},"datasets":{"__proto__":{"type":"inline","columns":[{"key":"a","type":"string"},{"key":"b","type":"number"}],"rows":[]}},"root":{"id":"root","type":"grid","children":[{"id":"c","type":"chart","dataset":"__proto__","props":{"chartType":"bar","x":"a","series":[{"field":"b"}]}}]}}',
    );
    const r = safeParseDocument(input);
    expect(r.diagnostics).toEqual([]);
    if (r.success) expect(Object.hasOwn(r.document.datasets, "__proto__")).toBe(true);
  });

  test("unknown top-level keys are reported even when another envelope field is invalid", () => {
    const r = safeParseDocument(
      base({ $schema: 5, tpyo: 1, root: { id: "root", type: "grid", children: [] } }),
      { strict: true },
    );
    expect(r.diagnostics.map((d) => d.code).sort()).toEqual(["field_dropped", "unknown_key"]);
  });

  test("a non-string value in an enum field is an error, not an unknown value", () => {
    for (const props of [
      { chartType: null, x: "a", series: [{ field: "b" }] },
      { chartType: 3, x: "a", series: [{ field: "b" }] },
    ]) {
      const doc = base({
        datasets: {
          d: {
            type: "inline",
            columns: [
              { key: "a", type: "string" },
              { key: "b", type: "number" },
            ],
            rows: [],
          },
        },
        root: {
          id: "root",
          type: "grid",
          children: [{ id: "c", type: "chart", dataset: "d", props }],
        },
      });
      const r = safeParseDocument(doc);
      expect(r.diagnostics.map((d) => [d.code, d.severity])).toEqual([["block_invalid", "error"]]);
    }
  });

  test("a strict-mode dataset rejected for unknown keys reports the same reason", () => {
    const doc = base({
      datasets: { d: { type: "inline", columns: [], rows: [], cache: true } },
      root: { id: "root", type: "grid", children: [] },
    });
    const r = safeParseDocument(doc, { strict: true });
    if (!r.success) throw new Error("expected success");
    const d = r.document.datasets.d;
    expect(d?.status === "invalid" && d.reason).toBe("unknown_key");
  });

  test("an invalid rendererVersion leaves rendererSatisfied undefined", () => {
    const r = safeParseDocument(
      base({ minRenderer: "0.2.0", root: { id: "root", type: "grid", children: [] } }),
      { rendererVersion: "v0.1.0" },
    );
    expect(r.success && r.rendererSatisfied).toBeUndefined();
  });
});

describe("review regressions (round 2)", () => {
  const doc = (extra: Record<string, unknown>, children: unknown[] = []) => ({
    version: "1",
    meta: { title: "t" },
    ...extra,
    root: { id: "root", type: "grid", children },
  });
  const kpi = (format: Record<string, unknown>) => ({
    id: "k",
    type: "kpi_grid",
    props: { items: [{ label: "a", value: 1, format }] },
  });
  const findBlock = (r: ReturnType<typeof safeParseDocument>, id: string) => {
    if (!r.success) throw new Error("expected success");
    const n =
      r.document.root.status === "ok"
        ? r.document.root.children.find((c) => c.status === "ok" && c.block.id === id)
        : undefined;
    if (n?.status !== "ok") throw new Error(`block ${id} not ok`);
    return n.block;
  };

  test("a format with an unusable combination is dropped from the parsed document", () => {
    const r = safeParseDocument(
      doc({}, [kpi({ minimumFractionDigits: 5, maximumFractionDigits: 2 })]),
    );
    expect(r.diagnostics.map((d) => d.code)).toEqual(["format_combination"]);
    const b = findBlock(r, "k");
    if (b.type !== "kpi_grid") throw new Error("type");
    expect(b.props.items[0]?.format).toBeUndefined();
  });

  test("a unit that Intl does not support is reported", () => {
    const r = safeParseDocument(doc({}, [kpi({ style: "unit", unit: "kilograms" })]));
    expect(r.diagnostics.map((d) => d.code)).toEqual(["format_combination"]);
    expect(
      safeParseDocument(doc({}, [kpi({ style: "unit", unit: "kilogram" })])).diagnostics,
    ).toEqual([]);
  });

  test("an unknown enum value in a dataset is a forward-compatible warning", () => {
    const r = safeParseDocument(
      doc(
        {
          datasets: { d: { type: "inline", columns: [{ key: "m", type: "currency" }], rows: [] } },
        },
        [{ id: "t", type: "table", dataset: "d" }],
      ),
    );
    expect(r.diagnostics.map((d) => [d.code, d.severity])).toEqual([
      ["unknown_value", "warning"],
      ["dataset_unusable", "warning"],
    ]);
  });

  test("blocks using a dataset of unknown type get a warning, not an error", () => {
    const r = safeParseDocument(
      doc({ datasets: { s: { type: "sql" } } }, [{ id: "t", type: "table", dataset: "s" }]),
    );
    expect(r.diagnostics.every((d) => d.severity === "warning")).toBe(true);
  });

  test("a literal mismatch on a container drops the field and keeps the container", () => {
    const r = safeParseDocument(
      doc({}, [{ id: "g", type: "grid", props: { columns: "12" }, children: [] }]),
    );
    expect(r.diagnostics.map((d) => d.code)).toEqual(["field_dropped"]);
    findBlock(r, "g");
  });

  test("non-JSON values under x-* keys do not make parsing throw", () => {
    const block = {
      id: "m",
      type: "markdown",
      props: { content: "x" },
      "x-onClick": () => {},
      foo: 1,
    };
    const r = safeParseDocument(doc({}, [block]));
    expect(r.diagnostics.map((d) => d.code)).toEqual(["unknown_key"]);
  });

  test("parsed datasets are a plain object", () => {
    const r = safeParseDocument(
      doc({ datasets: { d: { type: "inline", columns: [], rows: [] } } }),
    );
    if (!r.success) throw new Error("expected success");
    expect(Object.getPrototypeOf(r.document.datasets)).toBe(Object.prototype);
    expect(r.document.datasets.hasOwnProperty("d")).toBe(true);
  });

  test("very deep nesting becomes an invalid block instead of overflowing the stack", () => {
    let node: Record<string, unknown> = { id: "leaf", type: "markdown", props: { content: "x" } };
    for (let i = 0; i < 20_000; i++) node = { id: `g${i}`, type: "grid", children: [node] };
    const r = safeParseDocument({ version: "1", meta: { title: "t" }, root: node });
    expect(r.success).toBe(true);
    expect(r.diagnostics.map((d) => d.code)).toEqual(["block_invalid"]);
  });
});

describe("review regressions (round 3)", () => {
  const md = (id: string) => ({ id, type: "markdown", props: { content: id } });

  test("deep nesting with a repair on the root does not overflow the stack", () => {
    let node: Record<string, unknown> = md("leaf");
    for (let i = 0; i < 20_000; i++) node = { id: `g${i}`, type: "grid", children: [node] };
    node.foo = 1;
    const r = safeParseDocument({ version: "1", meta: { title: "t" }, root: node });
    expect(r.diagnostics.map((d) => d.code).sort()).toEqual(["block_invalid", "unknown_key"]);
  });

  test("a semantic problem on the root keeps the root and its children", () => {
    const dup = safeParseDocument({
      version: "1",
      meta: { title: "t" },
      root: { id: "main", type: "grid", children: [md("main"), md("ok")] },
    });
    if (!dup.success) throw new Error("expected success");
    expect(dup.document.root.status).toBe("ok");
    if (dup.document.root.status === "ok")
      expect(dup.document.root.children.map((c) => c.status)).toEqual(["invalid", "ok"]);

    const typo = safeParseDocument({
      version: "1",
      meta: { title: "t" },
      root: { id: "root", type: "grid", dataset: "typo", children: [md("a")] },
    });
    if (!typo.success) throw new Error("expected success");
    expect(typo.diagnostics.map((d) => d.code)).toEqual(["dataset_missing"]);
    expect(typo.document.root.status).toBe("ok");
  });

  test.each([false, true])(
    "switch defaultValue naming an unregistered custom block is not reported (strict: %p)",
    (strict) => {
      const codes = (defaultValue: string) =>
        safeParseDocument(
          {
            version: "1",
            meta: { title: "t" },
            root: {
              id: "root",
              type: "grid",
              children: [
                {
                  id: "s",
                  type: "switch",
                  props: { control: "tabs", defaultValue },
                  children: [md("a"), { id: "c", type: "custom", name: "unregistered", props: {} }],
                },
              ],
            },
          },
          { strict },
        )
          .diagnostics.map((d) => d.code)
          .sort();
      expect(codes("c")).toEqual(["unknown_custom_block"]);
      // A default that names no candidate is still reported.
      expect(codes("typo")).toEqual(["switch_default_not_found", "unknown_custom_block"]);
    },
  );

  test.each([
    ["an empty registry", []],
    ["a registry without that name", [funnelBlock]],
  ])(
    "switch defaultValue naming a custom block the app did not register is reported (%s)",
    (_label, blocks) => {
      const doc = {
        version: "1",
        meta: { title: "t" },
        root: {
          id: "root",
          type: "grid",
          children: [
            {
              id: "s",
              type: "switch",
              props: { control: "tabs", defaultValue: "c" },
              children: [md("a"), { id: "c", type: "custom", name: "unregistered", props: {} }],
            },
          ],
        },
      };
      const codes = safeParseDocument(doc, { blocks })
        .diagnostics.map((d) => d.code)
        .sort();
      expect(codes).toEqual(["switch_default_not_found", "unknown_custom_block"]);
    },
  );

  test("switch defaultValue pointing at a candidate that falls back is reported", () => {
    const r = safeParseDocument({
      version: "1",
      meta: { title: "t" },
      root: {
        id: "root",
        type: "grid",
        children: [
          {
            id: "s",
            type: "switch",
            props: { control: "tabs", defaultValue: "a" },
            children: [{ id: "a", type: "table", dataset: "missing" }, md("b")],
          },
        ],
      },
    });
    expect(r.diagnostics.map((d) => d.code).sort()).toEqual([
      "dataset_missing",
      "switch_default_not_found",
    ]);
  });

  test("unit is checked only with style unit, and never as an error", () => {
    const kpi = (format: Record<string, unknown>) => ({
      version: "1",
      meta: { title: "t" },
      root: {
        id: "root",
        type: "grid",
        children: [
          { id: "k", type: "kpi_grid", props: { items: [{ label: "a", value: 1, format }] } },
        ],
      },
    });
    expect(safeParseDocument(kpi({ style: "decimal", unit: "foo" })).diagnostics).toEqual([]);
    const r = safeParseDocument(kpi({ style: "unit", unit: "foo" }), { strict: true });
    expect(r.diagnostics.map((d) => [d.code, d.severity])).toEqual([
      ["format_combination", "warning"],
    ]);
  });

  test("compareSemver keeps precision on large numbers", () => {
    expect(compareSemver("0.0.9007199254740993", "0.0.9007199254740992")).toBe(1);
  });
});

describe("review regressions (round 4)", () => {
  const md = (id: string) => ({ id, type: "markdown", props: { content: id } });
  const withRoot = (root: Record<string, unknown>) => ({
    version: "1",
    meta: { title: "t" },
    root,
  });

  test("a bad own field on the root is dropped and the children still render", () => {
    for (const extra of [
      { visibility: ["print"] },
      { layout: { colSpan: 13 } },
      { title: 1 },
      { props: { columns: 6 } },
    ]) {
      const r = safeParseDocument(
        withRoot({ id: "r", type: "grid", ...extra, children: [md("a"), md("b")] }),
      );
      if (!r.success) throw new Error("expected success");
      expect(r.document.root.status).toBe("ok");
      expect(r.diagnostics.map((d) => d.code)).toEqual(["field_dropped"]);
    }
  });

  test("a switch with an unknown control keeps its candidates and falls back to tabs", () => {
    const r = safeParseDocument(
      withRoot({
        id: "s",
        type: "switch",
        props: { control: "carousel", label: "x" },
        children: [md("a")],
      }),
    );
    if (!r.success || r.document.root.status !== "ok") throw new Error("expected ok root");
    const b = r.document.root.block;
    expect(b.type === "switch" && b.props.control).toBe("tabs");
    expect(r.document.root.children).toHaveLength(1);
  });

  test("deeply nested opaque x-* values do not make the repair overflow", () => {
    let deep: unknown = 1;
    for (let i = 0; i < 100_000; i++) deep = [deep];
    const r = safeParseDocument(
      withRoot({ id: "r", type: "grid", children: [{ ...md("a"), "x-meta": deep, typo: 1 }] }),
    );
    expect(r.diagnostics.map((d) => d.code)).toEqual(["unknown_key"]);
  });

  test("the input document is not mutated by repairs", () => {
    const input = withRoot({ id: "r", type: "grid", children: [{ ...md("a"), typo: 1 }] });
    const before = JSON.stringify(input);
    safeParseDocument(input);
    expect(JSON.stringify(input)).toBe(before);
  });

  test("non-root containers with a duplicated id fall back (ADR 0002 A-8)", () => {
    const sw = { id: "period", type: "switch", props: { control: "tabs" }, children: [md("x")] };
    const r = safeParseDocument(
      withRoot({ id: "r", type: "grid", children: [sw, { ...sw, children: [md("y")] }] }),
    );
    if (!r.success || r.document.root.status !== "ok") throw new Error("expected ok root");
    expect(r.document.root.children.map((c) => c.status)).toEqual(["invalid", "invalid"]);
  });

  test("unknown keys in registered custom props are ignored with a warning", () => {
    const r = safeParseDocument(
      withRoot({
        id: "r",
        type: "grid",
        children: [
          {
            id: "f",
            type: "custom",
            name: "funnel",
            props: { steps: [{ label: "a", value: 1 }], color: "red" },
          },
        ],
      }),
      { blocks: [funnelBlock] },
    );
    expect(r.diagnostics.map((d) => [d.code, d.severity])).toEqual([["unknown_key", "warning"]]);
  });

  test("toJSONSchema with custom blocks does not claim the public $id", () => {
    expect(toJSONSchema({ blocks: [funnelBlock] }).$id).toBeUndefined();
    expect(toJSONSchema().$id).toBeDefined();
  });

  test("format problems are not reported for a dataset that is invalid for duplicate columns", () => {
    const r = safeParseDocument({
      version: "1",
      meta: { title: "t" },
      datasets: {
        d: {
          type: "inline",
          columns: [
            { key: "a", type: "number", format: { style: "unit" } },
            { key: "a", type: "string" },
          ],
          rows: [],
        },
      },
      root: { id: "r", type: "grid", children: [] },
    });
    expect(r.diagnostics.map((d) => d.code)).toEqual(["dataset_invalid"]);
  });
});

describe("strict mode: unknown-key diagnostic paths", () => {
  const withChild = (child: unknown) => ({
    version: "1",
    meta: { title: "t" },
    root: { id: "root", type: "grid", children: [child] },
  });
  const strictDiags = (child: unknown, blocks?: Parameters<typeof safeParseDocument>[1]) =>
    safeParseDocument(withChild(child), { strict: true, ...blocks }).diagnostics.map((d) => [
      d.code,
      d.severity,
      d.path,
    ]);
  const tolerantPaths = (child: unknown) =>
    safeParseDocument(withChild(child)).diagnostics.map((d) => d.path);

  test("an unknown key in props is reported at props, like tolerant mode", () => {
    const child = { id: "m", type: "markdown", props: { content: "x", smooth: true } };
    expect(strictDiags(child)).toEqual([
      ["unknown_key", "error", ["root", "children", 0, "props"]],
    ]);
    expect(tolerantPaths(child)).toEqual([["root", "children", 0, "props"]]);
  });

  test("a nested unknown key is reported at the object that holds it", () => {
    const child = {
      id: "c",
      type: "chart",
      dataset: "d",
      props: { chartType: "bar", x: "a", series: [{ field: "b", zzz: 1 }] },
    };
    expect(strictDiags(child)).toEqual([
      ["unknown_key", "error", ["root", "children", 0, "props", "series", 0]],
    ]);
  });

  test("a block-level unknown key stays at the block", () => {
    const child = { id: "m", type: "markdown", props: { content: "x" }, colour: "red" };
    expect(strictDiags(child)).toEqual([["unknown_key", "error", ["root", "children", 0]]]);
  });

  test("unknown keys in different places each get a diagnostic", () => {
    const child = {
      id: "m",
      type: "markdown",
      props: { content: "x", smooth: true },
      colour: "red",
    };
    const paths = strictDiags(child).map(
      ([code, severity, path]) => `${code}/${severity}/${JSON.stringify(path)}`,
    );
    expect(paths.sort()).toEqual(
      [
        `unknown_key/error/${JSON.stringify(["root", "children", 0])}`,
        `unknown_key/error/${JSON.stringify(["root", "children", 0, "props"])}`,
      ].sort(),
    );
  });

  test("the block is still invalid and carries its id", () => {
    const r = safeParseDocument(
      withChild({ id: "m", type: "markdown", props: { content: "x", smooth: true } }),
      { strict: true },
    );
    if (!r.success) throw new Error("expected success");
    expect(r.diagnostics[0]?.blockId).toBe("m");
    expect(r.document.root.status === "ok" && r.document.root.children[0]?.status).toBe("invalid");
  });

  test("a custom block's unknown key is reported where it is, not at props", () => {
    const child = {
      id: "f",
      type: "custom",
      name: "funnel",
      props: { steps: [{ label: "a", value: 1, extra: 1 }] },
    };
    expect(strictDiags(child, { blocks: [funnelBlock] })).toEqual([
      ["unknown_key", "error", ["root", "children", 0, "props", "steps", 0]],
    ]);
  });
});

describe("strict mode: unknown-key diagnostics for datasets and filters", () => {
  const doc = (extra: Record<string, unknown>) => ({
    version: "1",
    meta: { title: "t" },
    root: { id: "root", type: "grid", children: [] },
    ...extra,
  });
  const strictDiags = (extra: Record<string, unknown>) =>
    safeParseDocument(doc(extra), { strict: true }).diagnostics.map(
      (d) => [d.code, d.severity, d.path] as const,
    );
  const col = { key: "a", type: "number" };

  test("a dataset column's unknown key is reported at the column, like tolerant mode", () => {
    const datasets = { d: { type: "inline", columns: [{ ...col, zzz: 1 }], rows: [] } };
    expect(strictDiags({ datasets })).toEqual([
      ["unknown_key", "error", ["datasets", "d", "columns", 0]],
    ]);
    expect(safeParseDocument(doc({ datasets })).diagnostics.map((d) => d.path)).toEqual([
      ["datasets", "d", "columns", 0],
    ]);
  });

  test("a dataset keeps its invalid status and reason in strict mode", () => {
    const r = safeParseDocument(
      doc({ datasets: { d: { type: "inline", columns: [col], rows: [], cache: true } } }),
      { strict: true },
    );
    if (!r.success) throw new Error("expected success");
    const d = r.document.datasets.d;
    expect(d?.status === "invalid" && d.reason).toBe("unknown_key");
    expect(r.diagnostics.map((x) => [x.code, x.path])).toEqual([
      ["unknown_key", ["datasets", "d"]],
    ]);
  });

  test("a filter's unknown key is reported at the object that holds it, like tolerant mode", () => {
    const datasets = { d: { type: "inline", columns: [col], rows: [] } };
    const filters = [{ id: "f", type: "select", bindings: [{ dataset: "d", field: "a", zzz: 1 }] }];
    expect(strictDiags({ datasets, filters })).toEqual([
      ["unknown_key", "error", ["filters", 0, "bindings", 0]],
    ]);
    expect(safeParseDocument(doc({ datasets, filters })).diagnostics.map((d) => d.path)).toEqual([
      ["filters", 0, "bindings", 0],
    ]);
  });

  test("a filter with a structural error is still filter_invalid at the filter", () => {
    expect(strictDiags({ filters: [{ id: "f", type: "nope", bindings: [] }] })).toEqual([
      ["filter_invalid", "error", ["filters", 0]],
    ]);
  });

  test("the unknown-key message names the keys without repeating the path", () => {
    const root = {
      id: "root",
      type: "grid",
      children: [{ id: "m", type: "markdown", props: { content: "x", smooth: true } }],
    };
    const m = safeParseDocument(doc({ root }), { strict: true }).diagnostics[0]?.message;
    expect(m).toContain("smooth");
    expect(m).not.toContain("props:");
    expect(m).not.toContain("is invalid");
  });
});
