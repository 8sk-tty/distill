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

const propsOfBlock = (r: Parsed, id: string) =>
  (blockById(r, id) as { props?: Record<string, unknown> }).props ?? {};

/** The diagnostics of one code, as [severity, path]. */
function diagnosticsOf(r: Parsed, code: DiagnosticCode) {
  return r.diagnostics.filter((d) => d.code === code).map((d) => [d.severity, d.path]);
}

/** The block is kept; `conditionalFormats` (and optionally `rowDetail`) end up as given. */
function formatsBecome(
  code: DiagnosticCode,
  formats: object[] | undefined,
  paths: (string | number)[][],
): Expectation {
  return {
    outcome: "diagnostic",
    codes: [code],
    ok: ["t", "sibling"],
    check: (r) => {
      expect(propsOfBlock(r, "t").conditionalFormats).toEqual(formats);
      expect(diagnosticsOf(r, code)).toEqual(paths.map((p) => ["warning", p]));
    },
  };
}

const FORMAT_PATH = ["root", "children", 0, "props", "conditionalFormats"];
const SALES_GT_1_TONE = { column: "sales", when: { op: "gt", value: 1 }, tone: "positive" };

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

  // M3 shapes (C1a). The semantic M3 codes (refs, transform, conditional formats, chart options) are
  // in SEMANTIC below.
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
  // A bad entry of `transform.filter` / `transform.sort` costs only that entry (the other filters,
  // `sort`, `limit` and `pick` stay). A string a newer document may use for an enum (a filter `op`,
  // a sort `dir`) is `unknown_value`; any other bad part of the entry is `field_dropped`.
  "transform-filter-op-unknown": {
    outcome: "dropped",
    codes: ["unknown_value"],
    ok: ["t", "sibling"],
    check: (r) => {
      expect(blockById(r, "t").transform).toEqual({
        filter: [
          { field: "sales", op: "gt", value: 1 },
          { field: "cost", op: "lt", value: 55 },
        ],
        sort: [{ field: "sales", dir: "desc" }],
        limit: 2,
        pick: ["month", "sales"],
      });
      // The path is the index of the document as written.
      expect(diagnosticsOf(r, "unknown_value")).toEqual([
        ["warning", ["root", "children", 0, "transform", "filter", 1]],
      ]);
    },
  },
  "transform-filter-entry-invalid": {
    outcome: "dropped",
    codes: ["field_dropped"],
    ok: ["t", "sibling"],
    check: (r) => {
      expect(blockById(r, "t").transform).toEqual({
        filter: [{ field: "sales", op: "gt", value: 1 }],
        limit: 2,
      });
      expect(diagnosticsOf(r, "field_dropped")).toEqual([
        ["warning", ["root", "children", 0, "transform", "filter", 1]],
      ]);
    },
  },
  "transform-sort-dir-unknown": {
    outcome: "dropped",
    codes: ["unknown_value"],
    ok: ["t", "sibling"],
    check: (r) => {
      expect(blockById(r, "t").transform).toEqual({
        filter: [{ field: "sales", op: "gt", value: 1 }],
        sort: [{ field: "sales", dir: "desc" }],
        limit: 2,
      });
      expect(diagnosticsOf(r, "unknown_value")).toEqual([
        ["warning", ["root", "children", 0, "transform", "sort", 0]],
      ]);
    },
  },
  // The path of a part is its index in the document as written, also after an earlier entry of the
  // same array was dropped (an unknown `op` / `dir`): the unknown column is entry 1, not entry 0.
  "transform-index-after-entry-dropped": {
    outcome: "diagnostic",
    codes: ["column_not_found", "unknown_value"],
    ok: ["t", "sibling"],
    check: (r) => {
      // Every entry was dropped, so nothing is left of the transform.
      expect(blockById(r, "t")).not.toHaveProperty("transform");
      const t = ["root", "children", 0, "transform"];
      expect(diagnosticsOf(r, "unknown_value")).toEqual([
        ["warning", [...t, "filter", 0]],
        ["warning", [...t, "sort", 0]],
      ]);
      expect(diagnosticsOf(r, "column_not_found")).toEqual([
        ["warning", [...t, "filter", 1, "field"]],
        ["warning", [...t, "sort", 1, "field"]],
      ]);
    },
  },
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
  "footnote-lone-cr": fieldRemoved("a", "field_dropped", "footnote"),

  // An unknown value in a union (a newer `when.op`) is `unknown_value`, and costs only its entry.
  "table-conditional-format-op-unknown": {
    outcome: "dropped",
    codes: ["unknown_value"],
    ok: ["t", "sibling"],
    check: (r) => {
      expect(propsOfBlock(r, "t").conditionalFormats).toEqual([
        { column: "sales", when: { op: "gt", value: 100 }, tone: "positive" },
      ]);
      expect(diagnosticsOf(r, "unknown_value")).toEqual([
        ["warning", ["root", "children", 0, "props", "conditionalFormats", 0]],
      ]);
    },
  },
  // Rules 0 and 2 are removed when parsing (their tone is not a tone); the semantic diagnostics of
  // the later rules still name the index in the written JSON (rule 1 has an unknown column, rule 3 a reversed
  // range; rules 0 and 2 are removed in one pass), not the index in the array after the removal.
  "conditional-format-unknown-column-after-invalid": {
    outcome: "diagnostic",
    codes: ["column_not_found", "conditional_format_invalid", "field_dropped"],
    ok: ["t", "sibling"],
    check: (r) => {
      expect(propsOfBlock(r, "t").conditionalFormats).toBeUndefined();
      expect(diagnosticsOf(r, "column_not_found")).toEqual([
        ["warning", [...FORMAT_PATH, 1, "column"]],
      ]);
      expect(diagnosticsOf(r, "conditional_format_invalid")).toEqual([
        ["warning", [...FORMAT_PATH, 3]],
      ]);
      expect(diagnosticsOf(r, "field_dropped")).toEqual([
        ["warning", [...FORMAT_PATH, 0]],
        ["warning", [...FORMAT_PATH, 2]],
      ]);
    },
  },
  "table-conditional-format-entry-invalid": {
    outcome: "dropped",
    codes: ["field_dropped"],
    ok: ["t", "sibling"],
    check: (r) =>
      expect(propsOfBlock(r, "t").conditionalFormats).toEqual([
        { column: "sales", when: { op: "gt", value: 100 }, tone: "positive" },
      ]),
  },
  // An invalid v0.3 display option costs only that option; the block and its other options stay.
  "table-group-by-invalid": propsBecome("t", "field_dropped", { columns: ["month"] }),
  "table-row-detail-invalid": propsBecome("t", "field_dropped", {}),
  "table-subtotal-value-invalid": {
    outcome: "dropped",
    codes: ["field_dropped"],
    ok: ["t", "sibling"],
    check: (r) => {
      // Any invalid subtotal value is dropped on its own (a column named "format" is not special).
      expect((propsOfBlock(r, "t").groupBy as { subtotals: object[] }).subtotals).toEqual([
        { group: "east", values: { sales: 220 } },
        { group: "west", values: { sales: 90 } },
      ]);
      expect(diagnosticsOf(r, "field_dropped").map((d) => d[1])).toEqual([
        ["root", "children", 0, "props", "groupBy", "subtotals", 0, "values", "cost"],
        ["root", "children", 0, "props", "groupBy", "subtotals", 1, "values", "format"],
      ]);
    },
  },
  "chart-reference-lines-invalid": propsBecome("c", "field_dropped", {
    chartType: "bar",
    x: "month",
    series: [{ field: "sales" }],
  }),
  "chart-series-type-unknown": {
    outcome: "dropped",
    codes: ["field_dropped"],
    ok: ["c", "sibling"],
    check: (r) =>
      expect(propsOfBlock(r, "c").series).toEqual([{ field: "sales" }, { field: "cost" }]),
  },
  "kpi-target-invalid": {
    outcome: "dropped",
    codes: ["field_dropped"],
    ok: ["k", "sibling"],
    check: (r) =>
      expect((propsOfBlock(r, "k").items as object[])[0]).toEqual({ label: "Sales", value: 1 }),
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
  // A subtotal's `values` are checked like `totalRow.values` (m3.md 3.11): the unknown key goes
  // (forward, so a warning), the subtotal and its other values stay.
  "table-subtotal-unknown-column": {
    outcome: "diagnostic",
    codes: ["column_not_found"],
    ok: ["t", "sibling"],
    check: (r) => {
      expect((propsOfBlock(r, "t").groupBy as { subtotals: object[] }).subtotals).toEqual([
        { group: "east", values: { sales: 220 } },
        { group: "west", values: {} },
      ]);
      const at = ["root", "children", 0, "props", "groupBy", "subtotals"];
      expect(diagnosticsOf(r, "column_not_found")).toEqual([
        ["warning", [...at, 0, "values", "revnue"]],
        ["warning", [...at, 1, "values", "revnue"]],
      ]);
    },
  },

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
  // With no `props.columns`, a transform's `pick` is the displayed columns (m3.md 3.14).
  "table-sort-hidden-by-pick": {
    outcome: "diagnostic",
    codes: ["table_reference_removed"],
    ok: ["t", "sibling"],
    check: (r) => {
      const t = collect(r.document.root).find((n) => n.status === "ok" && n.block.id === "t");
      if (t?.status !== "ok" || t.block.type !== "table") throw new Error("table not ok");
      expect(t.block.props?.defaultSort).toEqual([]);
    },
  },
  // The base column set is the transform's non-empty `pick` (an empty `pick` is no pick; see
  // valid/table-sort-empty-pick). `props.columns` is checked against it, and when nothing of
  // `props.columns` is left the base set is displayed, not every dataset column.
  "table-columns-unknown-with-pick": {
    outcome: "diagnostic",
    codes: ["table_reference_removed"],
    ok: ["t", "sibling"],
    check: (r) => {
      const t = blockById(r, "t");
      if (t.type !== "table") throw new Error("table expected");
      expect(t.props?.columns).toEqual([]);
      expect(t.props?.defaultSort).toEqual([]);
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

  // M3 (C1b): references, transform, conditional formats and chart options. Tolerant mode drops the
  // smallest part and warns; strict mode reports the same findings as errors (the loop below).
  "insight-ref-not-found": {
    outcome: "diagnostic",
    codes: ["insight_ref_not_found"],
    ok: ["i", "src", "sibling"],
    check: (r) => {
      expect(propsOfBlock(r, "i").refs).toEqual([{ blockId: "src", label: "Source" }]);
      // Paths use the indices of the document as written.
      expect(diagnosticsOf(r, "insight_ref_not_found")).toEqual([
        ["warning", ["root", "children", 1, "props", "refs", 1, "blockId"]],
        ["warning", ["root", "children", 1, "props", "refs", 2, "blockId"]],
      ]);
    },
  },
  "insight-original-too-large": {
    outcome: "dropped",
    codes: ["field_dropped"],
    ok: ["i", "sibling"],
    check: (r) => {
      expect(propsOfBlock(r, "i")).toEqual({ summary: "edited", reviewStatus: "edited" });
      expect(diagnosticsOf(r, "field_dropped")).toEqual([
        ["warning", ["root", "children", 0, "props", "original"]],
      ]);
    },
  },
  "transform-on-ref": {
    outcome: "diagnostic",
    codes: ["transform_invalid"],
    ok: ["t", "sibling"],
    check: (r) => {
      expect(blockById(r, "t")).not.toHaveProperty("transform");
      expect(diagnosticsOf(r, "transform_invalid")).toEqual([
        ["warning", ["root", "children", 0, "transform"]],
      ]);
    },
  },
  "transform-type-mismatch": {
    outcome: "diagnostic",
    codes: ["transform_invalid"],
    ok: ["t", "sibling"],
    check: (r) => {
      expect(blockById(r, "t").transform).toEqual({
        filter: [{ field: "sales", op: "eq", value: 100 }],
        limit: 2,
      });
      expect(diagnosticsOf(r, "transform_invalid")).toEqual(
        [0, 2, 3].map((i) => ["warning", ["root", "children", 0, "transform", "filter", i]]),
      );
    },
  },
  "transform-unknown-column": {
    outcome: "diagnostic",
    codes: ["column_not_found"],
    ok: ["t", "sibling"],
    check: (r) => {
      expect(blockById(r, "t").transform).toEqual({
        filter: [{ field: "sales", op: "gt", value: 1 }],
        sort: [{ field: "sales", dir: "desc" }],
        pick: ["month", "sales"],
      });
      const t = ["root", "children", 0, "transform"];
      expect(diagnosticsOf(r, "column_not_found")).toEqual([
        ["warning", [...t, "filter", 0, "field"]],
        ["warning", [...t, "sort", 0, "field"]],
        ["warning", [...t, "pick", 1]],
      ]);
    },
  },
  // A chart reads only the columns of a non-empty `pick`, so a `pick` that leaves out its `x`, a
  // series field or `percentField` is dropped (alone: the filters, `sort` and `limit` stay) and
  // reported as `transform_invalid`. A `pick` that covers them stays. A transform that was only a
  // `pick` goes altogether.
  "transform-pick-omits-chart-column": {
    outcome: "diagnostic",
    codes: ["transform_invalid"],
    ok: ["c1", "c2", "c3", "c4", "c5", "sibling"],
    check: (r) => {
      expect(blockById(r, "c1").transform).toEqual({
        filter: [{ field: "sales", op: "gt", value: 1 }],
        limit: 2,
      });
      expect(blockById(r, "c2").transform).toEqual({ sort: [{ field: "sales", dir: "desc" }] });
      expect(blockById(r, "c3").transform).toEqual({ limit: 5 });
      expect(blockById(r, "c4").transform).toEqual({
        limit: 5,
        pick: ["month", "sales", "cost"],
      });
      expect(blockById(r, "c5")).not.toHaveProperty("transform");
      expect(diagnosticsOf(r, "transform_invalid")).toEqual(
        [0, 1, 2, 4].map((i) => ["warning", ["root", "children", i, "transform", "pick"]]),
      );
    },
  },
  "conditional-format-bar-no-max": formatsBecome(
    "conditional_format_invalid",
    [{ column: "cost", when: { op: "gt", value: 1 }, style: "bar", max: 100 }],
    [[...FORMAT_PATH, 0]],
  ),
  "conditional-format-bar-range": formatsBecome(
    "conditional_format_invalid",
    [{ column: "cost", when: { op: "gt", value: 1 }, style: "bar", max: 100, min: 10 }],
    [[...FORMAT_PATH, 0]],
  ),
  // m3.md 3.11: `bar` is for a cell only, so a bar rule aimed at a row is dropped whole.
  "conditional-format-bar-row-target": formatsBecome(
    "conditional_format_invalid",
    [{ column: "cost", when: { op: "gt", value: 1 }, style: "bar", max: 100, target: "cell" }],
    [[...FORMAT_PATH, 0]],
  ),
  "conditional-format-string-gt": formatsBecome(
    "conditional_format_invalid",
    [{ column: "sales", when: { op: "gt", value: 100 }, tone: "positive" }],
    [[...FORMAT_PATH, 0]],
  ),
  "conditional-format-between-reversed": formatsBecome(
    "conditional_format_invalid",
    [{ column: "sales", when: { op: "between", value: [100, 200] }, tone: "warning" }],
    [[...FORMAT_PATH, 0]],
  ),
  "conditional-format-tone-missing": formatsBecome(
    "conditional_format_invalid",
    [{ column: "sales", when: { op: "gt", value: 1 }, tone: "negative" }],
    [
      [...FORMAT_PATH, 0],
      [...FORMAT_PATH, 1],
    ],
  ),
  "conditional-format-unknown-column": {
    outcome: "diagnostic",
    codes: ["column_not_found"],
    ok: ["t", "sibling"],
    check: (r) => {
      const props = propsOfBlock(r, "t");
      expect(props.conditionalFormats).toEqual([SALES_GT_1_TONE]);
      expect(props.rowDetail).toEqual({ columns: ["cost"] });
      expect(diagnosticsOf(r, "column_not_found")).toEqual([
        ["warning", [...FORMAT_PATH, 0, "column"]],
        ["warning", ["root", "children", 0, "props", "rowDetail", "columns", 0]],
      ]);
    },
  },
  "chart-pie-two-series": {
    outcome: "diagnostic",
    codes: ["chart_option_ignored"],
    ok: ["c", "sibling"],
    check: (r) => {
      expect(propsOfBlock(r, "c").series).toEqual([{ field: "sales" }]);
      expect(diagnosticsOf(r, "chart_option_ignored")).toEqual([
        ["warning", ["root", "children", 0, "props", "series", 1]],
      ]);
    },
  },
  "chart-pie-center-value": {
    outcome: "diagnostic",
    codes: ["chart_option_ignored"],
    ok: ["c", "sibling"],
    check: (r) => {
      expect(propsOfBlock(r, "c")).toEqual({
        chartType: "pie",
        x: "region",
        series: [{ field: "sales" }],
      });
      expect(diagnosticsOf(r, "chart_option_ignored")).toEqual([
        ["warning", ["root", "children", 0, "props", "centerValue"]],
      ]);
    },
  },
  "chart-type-on-pie": {
    outcome: "diagnostic",
    codes: ["chart_option_ignored"],
    ok: ["c", "sibling"],
    check: (r) => {
      expect(propsOfBlock(r, "c")).toEqual({
        chartType: "donut",
        x: "region",
        series: [{ field: "sales" }],
      });
      const p = ["root", "children", 0, "props"];
      expect(diagnosticsOf(r, "chart_option_ignored").map((d) => d[1])).toEqual([
        [...p, "series", 0, "type"],
        [...p, "series", 0, "axis"],
        [...p, "referenceLines"],
        [...p, "annotations"],
      ]);
    },
  },
  "chart-series-type-on-scatter": {
    outcome: "diagnostic",
    codes: ["chart_option_ignored"],
    ok: ["c", "sibling"],
    check: (r) => expect(propsOfBlock(r, "c").series).toEqual([{ field: "cost" }]),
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

describe("callout original (m3.md 3.18)", () => {
  const callout = (original: string) => ({
    version: "1",
    meta: { title: "t" },
    root: {
      id: "root",
      type: "grid",
      children: [
        {
          id: "c",
          type: "callout",
          props: { body: "edited", reviewStatus: "edited", original: { body: original } },
        },
      ],
    },
  });
  test("20,000 characters are kept; one more drops only `original`", () => {
    expect(safeParseDocument(callout("あ".repeat(20_000))).diagnostics).toEqual([]);
    const over = safeParseDocument(callout("あ".repeat(20_001)));
    expect(over.diagnostics.map((d) => [d.code, d.severity, d.path])).toEqual([
      ["field_dropped", "warning", ["root", "children", 0, "props", "original"]],
    ]);
    const strict = safeParseDocument(callout("あ".repeat(20_001)), { strict: true });
    expect(strict.diagnostics.map((d) => d.severity)).toEqual(["error"]);
  });
  test("counts code points, not UTF-16 units", () => {
    // 10,000 emoji are 20,000 code points (20,000 + 10,000 UTF-16 units).
    expect(safeParseDocument(callout("😀".repeat(20_000))).diagnostics).toEqual([]);
    expect(safeParseDocument(callout("😀".repeat(20_001))).diagnostics).toHaveLength(1);
  });
  test("emoji in several texts add up as code points, the way applyBlockEdit counts them", () => {
    // 10,000 emoji plus "a" is 10,001 code points: well under the limit, although the emoji
    // alone are 20,000 UTF-16 units and the total would be 20,001 if each one counted twice.
    const insight = (summary: string, highlight: string) => ({
      version: "1",
      meta: { title: "t" },
      root: {
        id: "root",
        type: "grid",
        children: [
          {
            id: "i",
            type: "insight",
            props: {
              summary: "edited",
              reviewStatus: "edited",
              original: { summary, highlights: [{ text: highlight }] },
            },
          },
        ],
      },
    });
    expect(safeParseDocument(insight("😀".repeat(10_000), "a")).diagnostics).toEqual([]);
    // Right at the limit: 19,999 emoji + "a" is 20,000 code points; one more emoji is over.
    expect(safeParseDocument(insight("😀".repeat(19_999), "a")).diagnostics).toEqual([]);
    expect(safeParseDocument(insight("😀".repeat(20_000), "a")).diagnostics).toHaveLength(1);
  });
});
