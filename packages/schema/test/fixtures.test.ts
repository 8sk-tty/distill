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
};

const SEMANTIC: Record<string, Expectation> = {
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
