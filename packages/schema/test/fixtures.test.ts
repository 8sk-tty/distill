import { describe, expect, test } from "bun:test";
import {
  safeParseDocument,
  type BlockNode,
  type DiagnosticCode,
  type ParseResult,
} from "../src/index.ts";
import { funnelBlock, listFixtures, loadFixture } from "./helpers.ts";

type Outcome = "fatal" | "fallback" | "dropped" | "ignored" | "diagnostic";
interface Expectation {
  outcome: Outcome;
  codes: DiagnosticCode[];
  /** Paths of block nodes that must be invalid (fallback). */
  invalid?: string[];
  /** Ids of blocks that must still be ok. */
  ok?: string[];
  /** Dataset keys that must be unusable. */
  invalidDatasets?: string[];
  options?: Parameters<typeof safeParseDocument>[1];
  check?: (r: Extract<ParseResult, { success: true }>) => void;
}

function collect(node: BlockNode, out: BlockNode[] = []): BlockNode[] {
  out.push(node);
  if (node.status === "ok") for (const c of node.children) collect(c, out);
  return out;
}

function codesOf(r: ParseResult): DiagnosticCode[] {
  return [...new Set(r.diagnostics.map((d) => d.code))].sort();
}

const opts = { blocks: [funnelBlock] };

type Parsed = Extract<ParseResult, { success: true }>;

function blockById(r: Parsed, id: string) {
  const n = collect(r.document.root).find((x) => x.status === "ok" && x.block.id === id);
  if (n?.status !== "ok") throw new Error(`block ${id} not ok`);
  return n.block;
}

/** The meta field is removed; the rest of meta is kept. */
function metaDropped(field: string, code: DiagnosticCode = "field_dropped"): Expectation {
  return {
    outcome: "dropped",
    codes: [code],
    check: (r) => {
      expect(r.document.meta).not.toHaveProperty(field);
      expect(r.document.meta.subtitle).toBe("kept");
    },
  };
}

function reportBecomes(code: DiagnosticCode, report: object | undefined): Expectation {
  return {
    outcome: "dropped",
    codes: [code],
    ok: ["sibling"],
    check: (r) => expect(r.document.report).toEqual(report),
  };
}

/** The filter is kept without its `defaultValue`. */
function defaultRemoved(): Expectation {
  return {
    outcome: "dropped",
    codes: ["filter_default_invalid"],
    check: (r) => {
      expect(r.document.filters.map((f) => f.id)).toEqual(["f"]);
      expect(r.document.filters[0]).not.toHaveProperty("defaultValue");
    },
  };
}

/** The remaining filters, as [id, bound fields]. */
function filtersBecome(code: DiagnosticCode, expected: [string, string[]][]): Expectation {
  return {
    outcome: "dropped",
    codes: [code],
    check: (r) =>
      expect(r.document.filters.map((f) => [f.id, f.bindings.map((b) => b.field)])).toEqual(
        expected,
      ),
  };
}

/** The block is kept, with exactly these props. */
function propsBecome(id: string, code: DiagnosticCode, props: object): Expectation {
  return {
    outcome: "dropped",
    codes: [code],
    ok: [id, "sibling"],
    check: (r) => {
      const b = blockById(r, id) as { props?: object };
      expect(b.props ?? {}).toEqual(props);
    },
  };
}

function totalRowKeeps(keys: string[]): Expectation {
  return {
    outcome: "diagnostic",
    codes: ["column_not_found"],
    ok: ["t", "sibling"],
    check: (r) => {
      const b = blockById(r, "t");
      if (b.type !== "table") throw new Error("not a table");
      expect(Object.keys(b.props?.totalRow?.values ?? {})).toEqual(keys);
    },
  };
}

/** The theme loses only the invalid field; the rest of it and the blocks are kept. */
function themeBecomes(code: DiagnosticCode, theme: object | undefined): Expectation {
  return {
    outcome: "dropped",
    codes: [code],
    ok: ["a", "sibling"],
    check: (r) => expect(r.document.theme).toEqual(theme),
  };
}

/** The block is kept without this field. */
function fieldRemoved(id: string, code: DiagnosticCode, field: string): Expectation {
  return {
    outcome: "dropped",
    codes: [code],
    ok: [id, "sibling"],
    check: (r) => expect(blockById(r, id)).not.toHaveProperty(field),
  };
}

/** The whole block falls back to the invalid-block display. */
const blockFallsBack: Expectation = {
  outcome: "fallback",
  codes: ["block_invalid"],
  invalid: ["root.children[0]"],
  ok: ["sibling"],
};

const INVALID: Record<string, Expectation> = {
  "fatal-not-object": { outcome: "fatal", codes: ["document_not_object"] },
  "fatal-version-2": { outcome: "fatal", codes: ["unsupported_version"] },
  "fatal-root-missing": { outcome: "fatal", codes: ["root_invalid"] },
  "fatal-root-not-object": { outcome: "fatal", codes: ["root_invalid"] },

  "block-unknown-type": {
    outcome: "fallback",
    codes: ["unknown_block_type"],
    invalid: ["root.children[0]"],
    ok: ["sibling"],
  },
  "block-missing-id": {
    outcome: "fallback",
    codes: ["block_envelope_invalid"],
    invalid: ["root.children[0]"],
    ok: ["sibling"],
  },
  "block-not-object": {
    outcome: "fallback",
    codes: ["block_envelope_invalid"],
    invalid: ["root.children[0]"],
    ok: ["sibling"],
  },
  "layout-colspan-zero": {
    outcome: "fallback",
    codes: ["block_invalid"],
    invalid: ["root.children[0]"],
    ok: ["sibling"],
  },
  "layout-colspan-13": {
    outcome: "fallback",
    codes: ["block_invalid"],
    invalid: ["root.children[0]"],
    ok: ["sibling"],
  },
  "layout-colspan-float": {
    outcome: "fallback",
    codes: ["block_invalid"],
    invalid: ["root.children[0]"],
    ok: ["sibling"],
  },
  "layout-hidden-on-dashboard": {
    outcome: "ignored",
    codes: ["unknown_key"],
    ok: ["c", "sibling"],
  },
  "layout-template-outside-slides": {
    outcome: "ignored",
    codes: ["unknown_key"],
    ok: ["c", "sibling"],
  },
  "layout-x-key": { outcome: "ignored", codes: ["unknown_key"], ok: ["c", "sibling"] },
  "visibility-bad-value": {
    outcome: "fallback",
    codes: ["unknown_value"],
    invalid: ["root.children[0]"],
    ok: ["sibling"],
  },
  "print-maxrows-negative": {
    outcome: "fallback",
    codes: ["block_invalid"],
    invalid: ["root.children[0]"],
    ok: ["sibling"],
  },
  "kpi-sentiment-bad": {
    outcome: "fallback",
    codes: ["unknown_value"],
    invalid: ["root.children[0]"],
    ok: ["sibling"],
  },
  "kpi-comparison-kind-missing": {
    outcome: "fallback",
    codes: ["block_invalid"],
    invalid: ["root.children[0]"],
    ok: ["sibling"],
  },
  "kpi-value-string": {
    outcome: "fallback",
    codes: ["block_invalid"],
    invalid: ["root.children[0]"],
    ok: ["sibling"],
  },
  "chart-series-empty": {
    outcome: "fallback",
    codes: ["block_invalid"],
    invalid: ["root.children[0]"],
    ok: ["sibling"],
  },
  "chart-x-missing": {
    outcome: "fallback",
    codes: ["block_invalid"],
    invalid: ["root.children[0]"],
    ok: ["sibling"],
  },
  "chart-type-unknown": {
    outcome: "fallback",
    codes: ["unknown_value"],
    invalid: ["root.children[0]"],
    ok: ["sibling"],
  },
  "chart-dataset-missing": {
    outcome: "fallback",
    codes: ["block_invalid"],
    invalid: ["root.children[0]"],
    ok: ["sibling"],
  },
  "table-columns-not-array": {
    outcome: "fallback",
    codes: ["block_invalid"],
    invalid: ["root.children[0]"],
    ok: ["sibling"],
  },
  "insight-summary-missing": {
    outcome: "fallback",
    codes: ["block_invalid"],
    invalid: ["root.children[0]"],
    ok: ["sibling"],
  },
  "markdown-content-missing": {
    outcome: "fallback",
    codes: ["block_invalid"],
    invalid: ["root.children[0]"],
    ok: ["sibling"],
  },
  "switch-control-bad": { outcome: "dropped", codes: ["field_dropped"], ok: ["s", "sibling"] },
  "switch-children-missing": {
    outcome: "fallback",
    codes: ["block_invalid"],
    invalid: ["root.children[0]"],
    ok: ["sibling"],
  },
  "custom-name-missing": {
    outcome: "fallback",
    codes: ["block_invalid"],
    invalid: ["root.children[0]"],
    ok: ["sibling"],
  },
  "root-unknown-type": { outcome: "fallback", codes: ["unknown_block_type"], invalid: ["root"] },
  "root-not-container": { outcome: "fallback", codes: ["root_not_container"], invalid: ["root"] },

  "dataset-unknown-type": {
    outcome: "fallback",
    codes: ["dataset_unusable", "unknown_dataset_type"],
    invalidDatasets: ["bad"],
    invalid: ["root.children[0]"],
    ok: ["uses-good"],
  },
  "dataset-column-type-bad": {
    outcome: "fallback",
    codes: ["dataset_unusable", "unknown_value"],
    invalidDatasets: ["bad"],
    invalid: ["root.children[0]"],
    ok: ["uses-good"],
  },
  "dataset-row-not-object": {
    outcome: "dropped",
    codes: ["field_dropped"],
    ok: ["uses-bad", "uses-good"],
    check: (r) => {
      const d = r.document.datasets.bad;
      if (d?.status !== "ok" || d.dataset.type !== "inline") throw new Error("bad should be ok");
      expect(d.dataset.rows).toEqual([{}]);
    },
  },
  "dataset-cell-object": {
    outcome: "dropped",
    codes: ["field_dropped"],
    ok: ["uses-bad", "uses-good"],
    check: (r) => {
      const d = r.document.datasets.bad;
      if (d?.status !== "ok" || d.dataset.type !== "inline") throw new Error("bad should be ok");
      expect(d.dataset.rows).toEqual([{ a: null }]);
    },
  },
  "dataset-ref-sourcekey-missing": {
    outcome: "fallback",
    codes: ["dataset_invalid", "dataset_unusable"],
    invalidDatasets: ["bad"],
    invalid: ["root.children[0]"],
    ok: ["uses-good"],
  },

  "format-digits-21": {
    outcome: "dropped",
    codes: ["field_dropped"],
    ok: ["t", "sibling"],
    check: (r) => {
      const m = r.document.datasets.m;
      expect(m?.status).toBe("ok");
      if (m?.status === "ok" && m.dataset.type === "inline")
        expect(m.dataset.columns[1]?.format).toBeUndefined();
      else throw new Error("dataset m should be an ok inline dataset");
    },
  },
  "format-currency-lowercase": {
    outcome: "dropped",
    codes: ["field_dropped"],
    ok: ["k", "sibling"],
  },
  "meta-title-missing": {
    outcome: "dropped",
    codes: ["field_dropped"],
    check: (r) => expect(r.document.meta.title).toBe(""),
  },
  "meta-generated-at-bad": {
    outcome: "dropped",
    codes: ["field_dropped"],
    check: (r) => expect(r.document.meta.generatedAt).toBeUndefined(),
  },
  "min-renderer-not-semver": {
    outcome: "dropped",
    codes: ["field_dropped"],
    check: (r) => expect(r.document.minRenderer).toBeUndefined(),
  },
  "filter-bindings-missing": {
    outcome: "dropped",
    codes: ["filter_invalid"],
    check: (r) => expect(r.document.filters).toEqual([]),
  },
  "filter-type-unknown": {
    outcome: "dropped",
    codes: ["filter_invalid"],
    check: (r) => expect(r.document.filters).toEqual([]),
  },
  "filter-x-key": {
    outcome: "ignored",
    codes: ["unknown_key"],
    check: (r) => expect(r.document.filters).toHaveLength(1),
  },

  "block-unknown-key": { outcome: "ignored", codes: ["unknown_key"], ok: ["c", "sibling"] },
  "dataset-unknown-key": { outcome: "ignored", codes: ["unknown_key"], ok: ["t"] },
  "column-unknown-key": { outcome: "ignored", codes: ["unknown_key"], ok: ["t"] },
  "document-unknown-key": { outcome: "ignored", codes: ["unknown_key"] },

  // v0.2 (ADR 0002 D)
  "meta-period-from-missing": metaDropped("period"),
  "meta-period-format-bad": metaDropped("period"),
  "meta-period-unknown-key": {
    outcome: "ignored",
    codes: ["unknown_key"],
    check: (r) =>
      expect(r.document.meta).toEqual({
        title: "t",
        subtitle: "kept",
        period: { from: "2026-01-01", to: "2026-01-31" },
      }),
  },
  "meta-author-empty": metaDropped("author"),
  "meta-author-too-long": metaDropped("author"),
  "meta-author-newline": metaDropped("author"),
  "meta-author-bidi": metaDropped("author"),
  "meta-confidentiality-too-long": metaDropped("confidentiality"),
  "meta-confidentiality-c1-control": metaDropped("confidentiality"),
  "meta-confidentiality-line-separator": metaDropped("confidentiality"),
  "meta-confidentiality-arabic-letter-mark": metaDropped("confidentiality"),

  "report-not-object": reportBecomes("field_dropped", undefined),
  "report-cover-not-boolean": reportBecomes("field_dropped", { pageNumbers: true }),
  "report-page-numbers-not-boolean": reportBecomes("field_dropped", { cover: true }),
  "report-unknown-key": reportBecomes("unknown_key", { cover: true }),
  "report-x-key": reportBecomes("unknown_key", {}),

  "filter-default-number": defaultRemoved(),
  "filter-default-number-array": defaultRemoved(),
  "filter-default-range-unknown-key": defaultRemoved(),

  "stack-direction-bad": propsBecome("st", "field_dropped", { gap: "lg" }),
  "stack-gap-bad": propsBecome("st", "field_dropped", {}),
  "stack-align-bad": propsBecome("st", "field_dropped", {}),
  "stack-unknown-key": propsBecome("st", "unknown_key", {}),
  "stack-children-missing": {
    outcome: "fallback",
    codes: ["block_invalid"],
    invalid: ["root.children[0]"],
    ok: ["sibling"],
  },
  "section-numbered-not-boolean": propsBecome("se", "field_dropped", {}),
  "section-unknown-key": propsBecome("se", "unknown_key", {}),
  "section-children-missing": {
    outcome: "fallback",
    codes: ["block_invalid"],
    invalid: ["root.children[0]"],
    ok: ["sibling"],
  },
  "page-break-props": {
    outcome: "ignored",
    codes: ["unknown_key"],
    ok: ["pb", "sibling"],
    check: (r) => expect(blockById(r, "pb")).not.toHaveProperty("props"),
  },
  "root-stack": { outcome: "fallback", codes: ["root_not_container"], invalid: ["root"] },
  "root-section": { outcome: "fallback", codes: ["root_not_container"], invalid: ["root"] },

  "table-total-row-values-missing": propsBecome("t", "field_dropped", {}),
  "table-total-row-value-boolean": propsBecome("t", "field_dropped", { totalRow: { values: {} } }),
  "table-total-row-label-not-string": propsBecome("t", "field_dropped", {
    totalRow: { values: {} },
  }),
  "table-total-row-unknown-key": propsBecome("t", "unknown_key", { totalRow: { values: {} } }),
  "table-frozen-columns-negative": propsBecome("t", "field_dropped", {}),
  "table-frozen-columns-float": propsBecome("t", "field_dropped", {}),
  "table-mobile-unknown": propsBecome("t", "field_dropped", {}),
  "table-csv-not-boolean": propsBecome("t", "field_dropped", {}),

  // M3 shapes (C1a). Semantic M3 codes (refs, transform, conditional formats, chart options) are C1b.
  "theme-color-css-injection": themeBecomes("field_dropped", { colorScheme: "dark" }),
  "theme-palette-13": themeBecomes("field_dropped", { colorScheme: "dark" }),
  "theme-preset-unknown": themeBecomes("unknown_value", { colorScheme: "dark" }),
  "image-svg-data-uri": blockFallsBack,
  "image-http": blockFallsBack,
  "callout-body-missing": blockFallsBack,
  "source-newline": fieldRemoved("a", "field_dropped", "source"),
  "source-bidi-control": fieldRemoved("a", "field_dropped", "source"),
  // A shape-invalid transform costs only the transform: a container keeps its children, a leaf its data.
  "transform-invalid-on-container": {
    outcome: "dropped",
    codes: ["field_dropped"],
    ok: ["g", "a", "sibling"],
    check: (r) => expect(blockById(r, "g")).not.toHaveProperty("transform"),
  },
  "transform-invalid-on-table": fieldRemoved("t", "field_dropped", "transform"),
  "layout-rowspan-7": {
    outcome: "dropped",
    codes: ["field_dropped"],
    ok: ["c", "sibling"],
    check: (r) => expect(blockById(r, "c").layout).toEqual({ colSpan: 6 }),
  },
  "section-accordion-too-long": {
    outcome: "dropped",
    codes: ["field_dropped"],
    ok: ["s", "sibling"],
    check: (r) =>
      expect((blockById(r, "s") as { props?: object }).props).toEqual({ collapsible: true }),
  },
};

const SEMANTIC: Record<string, Expectation> = {
  // v0.2 (ADR 0002 D)
  "period-impossible-date": metaDropped("period", "period_invalid"),
  "period-reversed": metaDropped("period", "period_invalid"),
  "filter-duplicate-id": filtersBecome("filter_duplicate_id", [["other", ["region"]]]),
  "filter-binding-dataset-missing": filtersBecome("filter_binding_invalid", []),
  "filter-binding-column-missing": filtersBecome("filter_binding_invalid", [["f", ["region"]]]),
  "filter-binding-type-mismatch": filtersBecome("filter_binding_invalid", []),
  "filter-binding-ref-without-options": filtersBecome("filter_binding_invalid", []),
  "filter-binding-option-not-numeric": filtersBecome("filter_binding_invalid", []),
  "filter-default-shape-mismatch": defaultRemoved(),
  "filter-default-not-in-options": defaultRemoved(),
  "filter-default-date-impossible": defaultRemoved(),
  "table-total-row-unknown-column": totalRowKeeps(["amount"]),
  "table-total-row-prototype-keys": totalRowKeeps(["amount"]),

  "duplicate-id": {
    outcome: "fallback",
    codes: ["duplicate_id"],
    invalid: ["root.children[0]", "root.children[1]"],
    ok: ["other"],
  },
  "dataset-missing": {
    outcome: "fallback",
    codes: ["dataset_missing"],
    invalid: ["root.children[0]"],
    ok: ["sibling"],
  },
  "chart-ref-dataset": {
    outcome: "fallback",
    codes: ["chart_ref_dataset"],
    invalid: ["root.children[0]"],
    ok: ["sibling"],
  },
  "chart-unknown-column": {
    outcome: "fallback",
    codes: ["column_not_found"],
    invalid: ["root.children[0]"],
    ok: ["sibling"],
  },
  "table-unknown-column": {
    outcome: "diagnostic",
    codes: ["table_reference_removed"],
    ok: ["t", "sibling"],
    check: (r) => {
      const t = collect(r.document.root).find((n) => n.status === "ok" && n.block.id === "t");
      if (t?.status !== "ok" || t.block.type !== "table") throw new Error("table not ok");
      expect(t.block.props?.columns).toEqual(["month"]);
      expect(t.block.props?.defaultSort).toEqual([]);
    },
  },
  "format-min-gt-max": { outcome: "diagnostic", codes: ["format_combination"], ok: ["k"] },
  "format-currency-missing": { outcome: "diagnostic", codes: ["format_combination"], ok: ["k"] },
  "format-unit-missing": { outcome: "diagnostic", codes: ["format_combination"], ok: ["k"] },
  "format-timestyle-on-date": {
    outcome: "diagnostic",
    codes: ["format_combination"],
    ok: ["t"],
    check: (r) => {
      const m = r.document.datasets.m;
      if (m?.status !== "ok" || m.dataset.type !== "inline") throw new Error("m should be ok");
      expect(m.dataset.columns[0]?.format).toEqual({ dateStyle: "short" });
    },
  },
  "switch-default-not-found": {
    outcome: "diagnostic",
    codes: ["switch_default_not_found"],
    ok: ["s", "a"],
  },
  "timezone-invalid": {
    outcome: "dropped",
    codes: ["timezone_invalid"],
    check: (r) => expect(r.document.meta.timezone).toBeUndefined(),
  },
  "locale-invalid": {
    outcome: "dropped",
    codes: ["locale_invalid"],
    check: (r) => expect(r.document.meta.locale).toBeUndefined(),
  },
  "dataset-duplicate-column": {
    outcome: "fallback",
    codes: ["dataset_invalid", "dataset_unusable"],
    invalidDatasets: ["m"],
    invalid: ["root.children[0]"],
    ok: ["sibling"],
  },
  "min-renderer": {
    outcome: "diagnostic",
    codes: ["renderer_too_old"],
    options: { rendererVersion: "0.1.5" },
    check: (r) => expect(r.rendererSatisfied).toBe(false),
  },
};

function assertExpectation(name: string, input: unknown, e: Expectation) {
  const r = safeParseDocument(input, { ...opts, ...e.options });
  expect(codesOf(r)).toEqual([...e.codes].sort());
  if (e.outcome === "fatal") {
    expect(r.success).toBe(false);
    expect(r.diagnostics.every((d) => d.severity === "error")).toBe(true);
    return;
  }
  if (!r.success)
    throw new Error(`${name}: expected success, got ${JSON.stringify(r.diagnostics)}`);
  const nodes = collect(r.document.root);
  for (const p of e.invalid ?? []) {
    const n = nodes.find((x) => x.path === p);
    expect(n?.status, `${name}: ${p}`).toBe("invalid");
  }
  for (const id of e.ok ?? []) {
    const n = nodes.find((x) => x.status === "ok" && x.block.id === id);
    expect(n, `${name}: block ${id} should be ok`).toBeDefined();
  }
  for (const key of e.invalidDatasets ?? [])
    expect(r.document.datasets[key]?.status).toBe("invalid");
  if (e.outcome === "ignored" || e.outcome === "dropped" || e.outcome === "diagnostic") {
    expect(nodes.filter((n) => n.status === "invalid")).toEqual([]);
  }
  e.check?.(r);
}

describe("valid fixtures", () => {
  for (const name of listFixtures("valid")) {
    test(`${name}: no diagnostics in tolerant and strict mode`, () => {
      const input = loadFixture("valid", name);
      for (const strict of [false, true]) {
        const r = safeParseDocument(input, { ...opts, strict });
        expect(r.diagnostics).toEqual([]);
        expect(r.success).toBe(true);
      }
    });
  }
});

describe("invalid fixtures (tolerant mode)", () => {
  test("every fixture has an expectation", () => {
    expect(listFixtures("invalid")).toEqual(Object.keys(INVALID).sort());
  });
  for (const [name, e] of Object.entries(INVALID)) {
    test(`${name}: ${e.outcome}`, () => assertExpectation(name, loadFixture("invalid", name), e));
  }
});

describe("semantic fixtures (tolerant mode)", () => {
  test("every fixture has an expectation", () => {
    expect(listFixtures("semantic")).toEqual(Object.keys(SEMANTIC).sort());
  });
  for (const [name, e] of Object.entries(SEMANTIC)) {
    test(`${name}: ${e.outcome}`, () => assertExpectation(name, loadFixture("semantic", name), e));
  }
});

describe("strict mode", () => {
  for (const cat of ["invalid", "semantic"] as const) {
    for (const name of listFixtures(cat)) {
      test(`${cat}/${name}: reports at least one error`, () => {
        const e = (cat === "invalid" ? INVALID : SEMANTIC)[name];
        const r = safeParseDocument(loadFixture(cat, name), {
          ...opts,
          ...e?.options,
          strict: true,
        });
        expect(r.diagnostics.some((d) => d.severity === "error")).toBe(true);
      });
    }
  }
  test("unknown keys make the unit invalid in strict mode", () => {
    const r = safeParseDocument(loadFixture("invalid", "block-unknown-key"), {
      ...opts,
      strict: true,
    });
    if (!r.success) throw new Error("expected success");
    expect(collect(r.document.root).find((n) => n.path === "root.children[0]")?.status).toBe(
      "invalid",
    );
  });
});

describe("severity", () => {
  test("forward-compatible problems are warnings in tolerant mode", () => {
    for (const name of [
      "block-unknown-type",
      "block-unknown-key",
      "chart-type-unknown",
      "dataset-unknown-key",
      "filter-type-unknown",
    ]) {
      const r = safeParseDocument(loadFixture("invalid", name), opts);
      for (const d of r.diagnostics.filter((x) => x.code !== "dataset_unusable"))
        expect(d.severity, `${name}/${d.code}`).toBe("warning");
    }
  });
  test("structural failures of known blocks are errors", () => {
    const r = safeParseDocument(loadFixture("invalid", "chart-x-missing"), opts);
    expect(r.diagnostics.map((d) => d.severity)).toEqual(["error"]);
  });
  test("diagnostics carry a path and a category", () => {
    const r = safeParseDocument(loadFixture("semantic", "duplicate-id"), opts);
    for (const d of r.diagnostics) {
      expect(d.category).toBe("semantic");
      expect(Array.isArray(d.path)).toBe(true);
      expect(d.message.length).toBeGreaterThan(0);
    }
    const s = safeParseDocument(loadFixture("invalid", "chart-x-missing"), opts);
    expect(s.diagnostics[0]?.category).toBe("structural");
  });
});

describe("minRenderer", () => {
  test("satisfied when the renderer is new enough", () => {
    const r = safeParseDocument(loadFixture("semantic", "min-renderer"), {
      rendererVersion: "0.2.0",
    });
    expect(r.success && r.rendererSatisfied).toBe(true);
    expect(r.diagnostics).toEqual([]);
  });
  test("undefined when no renderer version is given", () => {
    const r = safeParseDocument(loadFixture("semantic", "min-renderer"));
    expect(r.success && r.rendererSatisfied).toBeUndefined();
  });
});
