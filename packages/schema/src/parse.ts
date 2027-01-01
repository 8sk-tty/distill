import type { z } from "zod";
import {
  boundValue,
  childOf,
  cutBehind,
  type CutNode,
  inputIndex,
  listCuts,
  MAX_VALUE_DEPTH,
  type UnitRules,
  writtenPath,
} from "./bounded.ts";
import { totalValueSchema } from "./blocks/props.ts";
import { checkClaims } from "./claims.ts";
import {
  BLOCK_TYPES,
  CONTAINER_TYPES,
  nodeSchemas,
  ROOT_TYPES,
  type Block,
  type BlockType,
  type RepeatBlock,
  type RepeatTemplate,
  type SchemaBlockDefinition,
  type WhenCondition,
} from "./blocks/schemas.ts";
import {
  DATASET_TYPES,
  holdsAllRows,
  cellSchema,
  inlineDatasetSchema,
  isCellValueValid,
  refDatasetSchema,
  type Column,
  type ColumnType,
  urlDatasetSchema,
  type Dataset,
} from "./dataset.ts";
import { cellsPerRow, documentSize, drawnBlock, RECOMMENDED } from "./document-size.ts";
import {
  envelopeSchema,
  metaSchema,
  reportSchema,
  type Meta,
  type ReportOptions,
} from "./document.ts";
import { isExtensionKey } from "./extensible.ts";
import { hasMoreChoicesThan, withChoices } from "./filter-choices.ts";
import { check as checkFilterValue } from "./filter-state.ts";
import {
  bindingProblem,
  defaultValueProblem,
  filterSchema,
  filterValueSchema,
  type Filter,
} from "./filter.ts";
import { checkFormatCombination, isSupportedUnit, type Format } from "./format.ts";
import { cutRows, repeatMax, resolveLimits, type DistillLimits } from "./limits.ts";
import { markdownCells } from "./markdown-cells.ts";
import { DEFAULT_PRINT_MAX_ROWS, MAX_PLAIN_TABLE_ROWS } from "./page-size.ts";
import { DEFAULT_REPEAT_MAX, expandRepeat } from "./repeat.ts";
import { compareSemver, isSemver } from "./semver.ts";
import { colorSchemeSchema, paletteSchema, type DocumentTheme } from "./theme.ts";
import { sanitizeTableSort } from "./sort.ts";
import { validTimeZone } from "./time-zone.ts";
import { opValueProblem } from "./compare.ts";
import { checkTransform } from "./transform.ts";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type DiagnosticCode =
  // fatal: the whole document fails (ADR 0002 A-1)
  | "document_not_object"
  | "unsupported_version"
  | "root_invalid"
  // structural
  | "block_envelope_invalid"
  | "block_invalid"
  | "unknown_block_type"
  | "unknown_value"
  | "unknown_custom_block"
  | "root_not_container"
  | "unknown_key"
  | "field_dropped"
  | "filter_invalid"
  // structural when the value has no FilterValue shape, semantic when it does not fit the filter
  | "filter_default_invalid"
  | "dataset_invalid"
  | "unknown_dataset_type"
  // semantic
  | "period_invalid"
  | "filter_duplicate_id"
  | "filter_binding_invalid"
  | "duplicate_id"
  | "dataset_missing"
  | "dataset_unusable"
  | "chart_ref_dataset"
  | "column_not_found"
  | "table_reference_removed"
  | "format_combination"
  | "switch_default_not_found"
  | "locale_invalid"
  | "timezone_invalid"
  | "renderer_too_old"
  // semantic (M3): reported by the semantic pass (`checkTree`); tolerant mode drops the part, strict mode fails
  | "insight_ref_not_found"
  | "transform_invalid"
  | "conditional_format_invalid"
  | "chart_option_ignored"
  // semantic (M5): a `crossFilter` or `when` that cannot work is dropped; the block stays
  | "cross_filter_invalid"
  | "repeat_invalid"
  | "filter_id_reserved"
  | "claim_mismatch"
  | "claim_row_not_found"
  | "claim_invalid"
  | "claim_unverifiable"
  | "when_invalid"
  // semantic (M4): the same, for the chart types and sparklines of v0.4
  | "chart_props_invalid"
  | "sparkline_invalid"
  // semantic (M9): a size limit was passed; the smallest unit is cut or falls back
  | "blocks_limit_exceeded"
  | "dataset_rows_truncated"
  | "dataset_columns_truncated"
  | "filters_limit_exceeded"
  | "string_too_long"
  | "filter_options_limit_exceeded"
  | "value_too_deep"
  | "repeat_limit_exceeded"
  | "claims_limit_exceeded"
  | "insight_items_limit_exceeded"
  | "charts_limit_exceeded"
  | "replicas_limit_exceeded"
  | "table_cells_limit_exceeded"
  | "markdown_cells_limit_exceeded"
  | "chart_series_limit_exceeded"
  // semantic (M10): more than the recommended size; everything is still drawn
  | "charts_over_recommended"
  | "chart_points_over_recommended"
  | "table_cells_over_recommended"
  | "blocks_over_recommended"
  | "data_cells_over_recommended"
  // semantic (M9): stands for the diagnostics left out past the 100th of one unit and code
  | "diagnostics_truncated";

export type DiagnosticSeverity = "error" | "warning";
export type DiagnosticCategory = "structural" | "semantic";
export type DiagnosticPath = (string | number)[];

export interface Diagnostic {
  code: DiagnosticCode;
  /**
   * "warning": a tolerated problem. Either a newer document may legitimately contain it (unknown
   * keys, types, values), or the parser repaired it by dropping a field, a format or a reference.
   * The unit may still fall back, as with an invalid url dataset (ADR 0002 D-8).
   * "error": a block or dataset cannot be used as written.
   * Strict mode reports every problem as an error, with three exceptions that stay warnings: a size over
   * the recommended one (`…_over_recommended`), a claim that could not be compared
   * (`claim_unverifiable`), and a unit the running Intl engine does not know (`format_combination`).
   */
  severity: DiagnosticSeverity;
  /** "structural": the JSON Schema can express it. "semantic": cross-references and combinations. */
  category: DiagnosticCategory;
  /** Location in the input document, e.g. ["root", "children", 2, "props", "x"]. */
  path: DiagnosticPath;
  message: string;
  /** Id of the block the diagnostic belongs to, when known. */
  blockId?: string;
}

export interface OkBlockNode {
  status: "ok";
  /** Structural path, e.g. "root.children[2]". */
  path: string;
  block: Block;
  /** Children of containers (empty for other blocks). */
  children: BlockNode[];
}

export interface InvalidBlockNode {
  status: "invalid";
  path: string;
  /** Raw id/type/title when they could be read, for the fallback display. */
  id?: string;
  type?: string;
  title?: string;
  /** raw `props.numbered`, kept only when it is a boolean */
  numbered?: boolean;
  reason: DiagnosticCode;
  message: string;
}

export type BlockNode = OkBlockNode | InvalidBlockNode;

export type DatasetEntry =
  | { status: "ok"; dataset: Dataset }
  | { status: "invalid"; reason: DiagnosticCode; message: string };

export interface ParsedDocument {
  $schema?: string;
  version: "1";
  minRenderer?: string;
  meta: Meta;
  datasets: Record<string, DatasetEntry>;
  /**
   * Usable filters, applied by renderers from v0.2: invalid bindings and defaults are removed, and
   * so are filters that share an id or lost every binding.
   */
  filters: Filter[];
  report?: ReportOptions;
  /** The usable parts of `theme`: an invalid field is dropped, the rest is kept. */
  theme?: DocumentTheme;
  root: BlockNode;
  /** What the size limits left out, for the notices the reader sees. Absent when nothing was. */
  truncated?: {
    /** Blocks dropped after `maxBlocks`. The count stops at 100,000: that many or more. */
    blocks: number;
    /**
     * Filters dropped, made unusable, taken off one of their datasets or left without their default
     * (also when the rows that held it were cut), and the conditions of a block's `transform.filter`
     * that were removed, themselves or with their column.
     */
    filters: number;
    /** Datasets that lost rows at the end (`rows`), or columns or over-long cells (`values`). */
    datasets: { id: string; rows: boolean; values: boolean }[];
  };
}

export type ParseResult =
  | {
      success: true;
      document: ParsedDocument;
      diagnostics: Diagnostic[];
      /** Whether `rendererVersion` satisfies `minRenderer`. Undefined when `rendererVersion` is absent or not valid semver. */
      rendererSatisfied: boolean | undefined;
    }
  | { success: false; diagnostics: Diagnostic[] };

/**
 * Options for `safeParseDocument`.
 *
 * The schema package validates the v1 shape and is not tied to what a renderer version can draw.
 * Values that are valid v1 but not yet supported by a renderer (reserved `chartType` values, `url`
 * datasets before v0.5, `filters` before v0.2, `control: "segmented"`, `mode: "slides"`) parse without
 * diagnostics; the renderer shows the fallback or warning for them.
 */
export interface ParseOptions {
  /** Strict mode (Playground, CLI): unknown keys and forward-compatible problems become errors. */
  strict?: boolean;
  /** Version of `@8sk-tty/distill` doing the rendering (semver), checked against `minRenderer`. */
  rendererVersion?: string;
  /**
   * Registered custom blocks. A custom block whose name is not registered falls back and reports
   * `unknown_custom_block`, whether or not `blocks` is passed. With `blocks` left out (the app that
   * renders the document registers them, as with the CLI) two checks differ: a switch
   * `defaultValue` that names an unregistered custom block is accepted (with `blocks: []` or any
   * list it reports `switch_default_not_found`), and a repeat whose template is one still has its
   * `dataset`, `by` and `values` checked.
   */
  blocks?: readonly SchemaBlockDefinition[];
  /**
   * Size limits that replace `DEFAULT_LIMITS`, smaller or larger (`maxDepth`, `maxRepeatInstances`
   * and `maxClaimsPerInsight` only smaller). A value that is not a positive integer is ignored.
   */
  limits?: Partial<DistillLimits> | undefined;
}

export class DistillParseError extends Error {
  readonly diagnostics: Diagnostic[];
  constructor(diagnostics: Diagnostic[]) {
    super(`Invalid Distill document: ${diagnostics.map((d) => d.message).join("; ")}`);
    this.name = "DistillParseError";
    this.diagnostics = diagnostics;
  }
}

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

interface Ctx {
  strict: boolean;
  limits: DistillLimits;
  diagnostics: Diagnostic[];
  registry: Map<string, SchemaBlockDefinition>;
  /** False when the caller gave no `blocks` at all (e.g. the CLI), so custom blocks cannot be checked. */
  hasRegistry: boolean;
  /** Keeps a custom block that is not registered, its props unchecked (`parseForQueries`). */
  keepUnregistered: boolean;
  /**
   * Repeats whose template is a custom block that cannot be checked without a registry, keyed by
   * the parsed block: `checkTree` checks the repeat itself and then puts this fallback in its place.
   */
  heldRepeats: WeakMap<object, InvalidBlockNode>;
  /**
   * A table's conditional format, or an entry of a transform's `filter` / `sort` -> its index in
   * the written array (repair removes the invalid ones, so the semantic check cannot count). Keyed
   * by the parsed object.
   */
  ruleIndex: WeakMap<object, number>;
  /**
   * url datasets rejected as dataset_invalid. It and the dataset_unusable that follows are only
   * warnings in tolerant mode (ADR 0002 D-8), unlike the same codes for inline and ref.
   */
  invalidUrlDatasets: WeakSet<DatasetEntry>;
  /** Blocks read so far, for `maxBlocks`. */
  blocks: number;
  /** The cells of the markdown tables that are drawn. */
  markdownCells: number;
  /** The written objects of the block being read and of its ancestors: a repeat of one is a cycle. */
  ancestors: Set<object>;
  /** What the limits left out: `ParsedDocument.truncated`. */
  truncated: {
    blocks: number;
    filters: number;
    datasets: Map<string, { rows: boolean; values: boolean }>;
  };
  /**
   * Problems counted but not listed (the cells `cutRows` does not name, the cuts past the 100th of
   * a unit), for `capDiagnostics`.
   */
  unreported: {
    path: DiagnosticPath;
    code: DiagnosticCode;
    count: number;
    blockId?: string | undefined;
  }[];
  /**
   * What `bounded` removed from each unit, keyed by the JSON of the unit's path: `report` turns the
   * indexes of what is left into those of the input.
   */
  units: Map<string, CutNode>;
  /** Keys of the columns `cutColumns` removed, per dataset. */
  cutColumns: Map<string, Set<string>>;
}

const SEMANTIC_CODES = new Set<DiagnosticCode>([
  "duplicate_id",
  "dataset_missing",
  "dataset_unusable",
  "chart_ref_dataset",
  "column_not_found",
  "table_reference_removed",
  "format_combination",
  "switch_default_not_found",
  "locale_invalid",
  "timezone_invalid",
  "renderer_too_old",
  "period_invalid",
  "filter_duplicate_id",
  "filter_binding_invalid",
  "insight_ref_not_found",
  "transform_invalid",
  "conditional_format_invalid",
  "chart_option_ignored",
  "chart_props_invalid",
  "sparkline_invalid",
  "cross_filter_invalid",
  "when_invalid",
  "repeat_invalid",
  "filter_id_reserved",
  "claim_mismatch",
  "claim_row_not_found",
  "claim_invalid",
  "claim_unverifiable",
  "blocks_limit_exceeded",
  "dataset_rows_truncated",
  "dataset_columns_truncated",
  "filters_limit_exceeded",
  "string_too_long",
  "filter_options_limit_exceeded",
  "value_too_deep",
  "repeat_limit_exceeded",
  "claims_limit_exceeded",
  "insight_items_limit_exceeded",
  "charts_limit_exceeded",
  "replicas_limit_exceeded",
  "table_cells_limit_exceeded",
  "markdown_cells_limit_exceeded",
  "chart_series_limit_exceeded",
  "charts_over_recommended",
  "chart_points_over_recommended",
  "table_cells_over_recommended",
  "blocks_over_recommended",
  "data_cells_over_recommended",
  "diagnostics_truncated",
]);

/**
 * Problems that a newer document can legitimately contain: warnings, errors in strict mode.
 * An invalid url dataset is treated the same way, per report rather than by code (ADR 0002 D-8).
 */
const FORWARD_CODES = new Set<DiagnosticCode>([
  "unknown_block_type",
  "unknown_value",
  "unknown_custom_block",
  "unknown_key",
  "unknown_dataset_type",
  "field_dropped",
  "filter_invalid",
  "table_reference_removed",
  "format_combination",
  "switch_default_not_found",
  "locale_invalid",
  "timezone_invalid",
  "renderer_too_old",
  "period_invalid",
  "filter_duplicate_id",
  "filter_binding_invalid",
  "filter_default_invalid",
  "insight_ref_not_found",
  "transform_invalid",
  "conditional_format_invalid",
  "chart_option_ignored",
  "chart_props_invalid",
  "sparkline_invalid",
  "cross_filter_invalid",
  "when_invalid",
  "repeat_invalid",
  "filter_id_reserved",
  "claim_mismatch",
  "claim_row_not_found",
  "claim_invalid",
  "claim_unverifiable",
  "blocks_limit_exceeded",
  "dataset_rows_truncated",
  "dataset_columns_truncated",
  "filters_limit_exceeded",
  "string_too_long",
  "filter_options_limit_exceeded",
  "value_too_deep",
  "repeat_limit_exceeded",
  "claims_limit_exceeded",
  "insight_items_limit_exceeded",
  "charts_limit_exceeded",
  "replicas_limit_exceeded",
  "table_cells_limit_exceeded",
  "markdown_cells_limit_exceeded",
  "chart_series_limit_exceeded",
]);

function report(
  ctx: Ctx,
  code: DiagnosticCode,
  path: DiagnosticPath,
  message: string,
  extra: {
    blockId?: string | undefined;
    category?: DiagnosticCategory;
    forward?: boolean;
    severity?: DiagnosticSeverity;
    /** `path` is already one into the input, not into what `bounded` left of it. */
    written?: boolean;
  } = {},
): void {
  const forward = extra.forward ?? FORWARD_CODES.has(code);
  const d: Diagnostic = {
    code,
    severity: extra.severity ?? (forward && !ctx.strict ? "warning" : "error"),
    category: extra.category ?? (SEMANTIC_CODES.has(code) ? "semantic" : "structural"),
    path: extra.written ? path : writtenPath(ctx.units, path),
    message,
  };
  if (extra.blockId !== undefined) d.blockId = extra.blockId;
  ctx.diagnostics.push(d);
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function pathToString(path: DiagnosticPath): string {
  let s = "";
  for (const p of path) s += typeof p === "number" ? `[${p}]` : s === "" ? p : `.${p}`;
  return s;
}

function describeIssues(issues: readonly z.core.$ZodIssue[]): string {
  let text = "";
  // No further than a message can hold: there may be hundreds of thousands of issues.
  for (const i of issues) {
    if (text !== "") text += "; ";
    text +=
      i.path.length > 0 ? `${pathToString(i.path as DiagnosticPath)}: ${i.message}` : i.message;
    if (text.length > MAX_MESSAGE) break;
  }
  return text;
}

const CUT_CODES = { long: "string_too_long", deep: "value_too_deep" } as const;
/** The reasons of a dataset that a limit made unusable. */
const LIMIT_REASONS = new Set<DiagnosticCode>(Object.values(CUT_CODES));

/** `issues` of the unit at `base`, their paths as written in the input. */
function writtenIssues(ctx: Ctx, base: DiagnosticPath, issues: readonly Issue[]): Issue[] {
  return issues.map((issue) => ({
    ...issue,
    path: writtenPath(ctx.units, [...base, ...issue.path]).slice(base.length),
  }));
}

/** `value` within the limits (see `boundValue`), each cut reported at `base`. */
function bounded(
  ctx: Ctx,
  value: unknown,
  base: DiagnosticPath,
  rules: UnitRules = {},
): { value: unknown; found: CutNode | undefined } {
  const r = boundValue(value, ctx.limits.maxStringLength, rules);
  if (!r.found) return r;
  ctx.units.set(JSON.stringify(base), r.found);
  const id = isPlainObject(r.value) && base[0] === "root" ? r.value.id : undefined;
  const blockId = typeof id === "string" && id !== "" ? id : undefined;
  const { cuts, omitted } = listCuts(r.found, MAX_PER_UNIT);
  for (const cut of cuts) {
    const what =
      cut.kind === "long"
        ? `Text over ${ctx.limits.maxStringLength} characters removed`
        : `A value that refers to itself or nests more than ${MAX_VALUE_DEPTH} levels removed`;
    const path = [...base, ...cut.path];
    report(ctx, CUT_CODES[cut.kind], path, what, { blockId, written: true });
  }
  for (const kind of ["long", "deep"] as const)
    if (omitted[kind] > 0)
      ctx.unreported.push({ path: base, code: CUT_CODES[kind], count: omitted[kind], blockId });
  return r;
}

/**
 * The limit that made a unit unusable, when cuts explain every issue. The cut is already reported,
 * so the fallback adds no diagnostic of its own.
 */
function limitBehind(
  found: CutNode | undefined,
  issues: readonly Issue[],
  prefix: readonly PropertyKey[] = [],
): DiagnosticCode | undefined {
  const kind = found && cutBehind(found, issues, prefix);
  return kind && CUT_CODES[kind];
}

/** Exempt from `maxStringLength`: the fields of a block with a `maxLength` of their own. */
const ENVELOPE_OWN = ["source", "footnote", "emptyMessage"];
const PROPS_OWN: Partial<Record<BlockType, string[]>> = {
  callout: ["body"],
  chart: [
    "alt",
    "annotations.*.text",
    "axes.primary.label",
    "axes.secondary.label",
    "referenceLines.*.label",
  ],
  divider: ["label"],
  image: ["src", "alt", "caption"],
  insight: ["claims.*.text", "refs.*.label"],
  kpi_grid: ["items.*.target.label"],
  section: ["accordionGroup", "notes"],
  table: ["sparklines.*.label"],
};

/**
 * A condition on what is shown or checked is never narrowed or widened by a limit: a cut inside one
 * removes all of it, with the effect an invalid one has (a `when` or a claim as a whole, one entry
 * of a transform's `filter`, the `crossFilter`, a filter's default).
 */
const WHOLE = ["when", "transform.filter.*"];
const PROPS_WHOLE: Partial<Record<BlockType, string[]>> = {
  chart: ["props.crossFilter"],
  insight: ["props.claims.*"],
};

/**
 * The optional parts and list entries of `props` that have keys they cannot do without. A cut of one
 * of those costs the part, not the block. A list left shorter than its minimum still does.
 */
const PROPS_PARTS: Partial<Record<BlockType, Record<string, string[]>>> = {
  callout: { original: ["body"] },
  chart: {
    "annotations.*": ["x"],
    "referenceLines.*": ["value"],
    "series.*": ["field"],
  },
  insight: {
    "concerns.*": ["text"],
    "highlights.*": ["text"],
    original: ["summary"],
    "original.concerns.*": ["text"],
    "original.highlights.*": ["text"],
    "refs.*": ["blockId"],
  },
  kpi_grid: {
    "items.*": ["label", "value"],
    "items.*.comparisons.*": ["value", "kind"],
  },
  table: { "defaultSort.*": ["field", "dir"], "groupBy.subtotals.*": ["group"] },
};

/** The entry of a by-type table for `type`, which the document wrote. */
function ofType<T>(table: Partial<Record<BlockType, T>>, type: unknown): T | undefined {
  return typeof type === "string" && Object.hasOwn(table, type)
    ? table[type as BlockType]
    : undefined;
}

function blockRules(type: unknown): UnitRules {
  return {
    ownLimit: new Set([
      ...ENVELOPE_OWN,
      ...(ofType(PROPS_OWN, type) ?? []).map((p) => `props.${p}`),
    ]),
    skip: new Set(type === "repeat" ? ["children", "props.template"] : ["children"]),
    extensible: new Set([""]),
    whole: new Set([...WHOLE, ...(ofType(PROPS_WHOLE, type) ?? [])]),
    parts: new Map(
      Object.entries(ofType(PROPS_PARTS, type) ?? {}).map(([part, keys]) => [
        `props.${part}`,
        keys,
      ]),
    ),
  };
}

const META_RULES: UnitRules = { ownLimit: new Set(["author", "confidentiality"]) };

const FILTER_RULES: UnitRules = { whole: new Set(["defaultValue"]) };

const DATASET_RULES: UnitRules = {
  ownLimit: new Set(["url"]),
  skip: new Set(["rows"]),
  extensible: new Set(["", "columns.*"]),
};

/** Where the count of dropped blocks stops. */
export const MAX_COUNTED = 100_000;

/** The blocks in `raw` and below, counted up to `most`. */
function countBlocks(raw: unknown, most: number): number {
  let count = 0;
  const open: unknown[] = [raw];
  while (open.length > 0 && count < most) {
    const node = open.pop();
    count++;
    if (!isPlainObject(node) || !Array.isArray(node.children)) continue;
    for (const child of node.children) {
      if (count + open.length >= most) break;
      open.push(child);
    }
  }
  return count;
}

const MAX_PER_UNIT = 100;
const MAX_MESSAGE = 1_000;

function clip(message: string): string {
  if (message.length <= MAX_MESSAGE) return message;
  const cut = message.slice(0, MAX_MESSAGE - 1);
  return `${/[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut}…`;
}

/**
 * The dataset, filter or block a diagnostic is about: its path and a key to count by. `short` stands
 * in for a string in the key: a dataset key or block id is as long as its writer made it.
 */
function unitOf(
  path: DiagnosticPath,
  blockId: string | undefined,
  short: (text: string) => string,
): [string, DiagnosticPath] {
  const keyOf = (at: DiagnosticPath) =>
    JSON.stringify(at.map((part) => (typeof part === "string" ? short(part) : part)));
  if (path[0] === "datasets" || path[0] === "filters") {
    const at = path.slice(0, 2);
    return [keyOf(at), at];
  }
  let end = path[0] === "root" ? 1 : Math.min(path.length, 1);
  while (path[0] === "root" && path[end] === "children" && typeof path[end + 1] === "number")
    end += 2;
  const at = path.slice(0, end);
  return [blockId === undefined ? keyOf(at) : short(blockId), at];
}

/**
 * At most 100 diagnostics per unit and code, then one `diagnostics_truncated` with the count of the
 * rest, as severe as the worst of them (m9.md 3.6). Messages are clipped.
 */
function capDiagnostics(ctx: Ctx): Diagnostic[] {
  interface Group {
    kept: number;
    omitted: number;
    severity: DiagnosticSeverity;
    code: DiagnosticCode;
    path: DiagnosticPath;
    blockId: string | undefined;
  }
  const groups = new Map<string, Group>();
  const out: Diagnostic[] = [];
  const numbers = new Map<string, string>();
  const short = (text: string) => {
    let number = numbers.get(text);
    if (number === undefined) numbers.set(text, (number = `#${numbers.size}`));
    return number;
  };
  const groupOf = (code: DiagnosticCode, path: DiagnosticPath, blockId?: string): Group => {
    const [unit, at] = unitOf(path, blockId, short);
    const key = `${code} ${unit}`;
    let group = groups.get(key);
    if (!group) {
      group = { kept: 0, omitted: 0, severity: "warning", code, path: at, blockId };
      groups.set(key, group);
    }
    return group;
  };
  for (const d of ctx.diagnostics) {
    const group = groupOf(d.code, d.path, d.blockId);
    if (group.kept < MAX_PER_UNIT) {
      group.kept++;
      d.message = clip(d.message);
      out.push(d);
    } else {
      group.omitted++;
      if (d.severity === "error") group.severity = "error";
    }
  }
  for (const { code, path, count, blockId } of ctx.unreported) {
    const group = groupOf(code, path, blockId);
    group.omitted += count;
    if (ctx.strict) group.severity = "error";
  }
  for (const g of groups.values()) {
    if (g.omitted === 0) continue;
    const d: Diagnostic = {
      code: "diagnostics_truncated",
      severity: g.severity,
      category: "semantic",
      path: g.path,
      message: `${g.omitted} more "${g.code}" diagnostics were left out`,
    };
    if (g.blockId !== undefined) d.blockId = g.blockId;
    out.push(d);
  }
  return out;
}

type Issue = z.core.$ZodIssue;

interface UnitResult<T> {
  ok: boolean;
  data?: T;
  /** Issues that made the unit invalid. */
  issues: Issue[];
  /** Unknown keys stripped in tolerant mode. */
  ignored: Issue[];
  /**
   * Fields removed in tolerant mode (e.g. an invalid `format`). Every path (here and in `ignored`)
   * names its elements by their index in the input, not in the array after earlier repairs.
   */
  dropped: { path: DiagnosticPath; issues: Issue[]; unknown: boolean }[];
  /** The input indexes of the array elements that repair removed, per array (see `inputIndex`). */
  removed: RemovedElements;
}

/** Input indexes (ascending) of the elements repair removed from an array, keyed by the array's input path. */
type RemovedElements = Map<string, number[]>;

/** `path` (into the repaired value) as a path into the input: every array index is its input index. */
function inputPath(removed: RemovedElements, path: readonly PropertyKey[]): PropertyKey[] {
  const out: PropertyKey[] = [];
  for (const key of path)
    out.push(typeof key === "number" ? inputIndex(removed.get(JSON.stringify(out)), key) : key);
  return out;
}

function shallowCopy(v: unknown): unknown {
  if (Array.isArray(v)) return [...v];
  if (isPlainObject(v)) {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v))
      Object.defineProperty(out, k, {
        value: x,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    return out;
  }
  return v;
}

/**
 * Copy-on-write along one path: every object on the way to the last key is copied once, so the
 * caller's input is never mutated and nothing outside the path is copied (no recursion, no depth limit).
 */
function makeWritable(root: unknown, path: readonly PropertyKey[], copied: WeakSet<object>): void {
  let cur = root as Record<PropertyKey, unknown>;
  for (let i = 0; i < path.length - 1; i++) {
    const key = path[i] as PropertyKey;
    const child = cur[key];
    if (!isPlainObject(child) && !Array.isArray(child)) return;
    if (!copied.has(child)) {
      const c = shallowCopy(child) as Record<PropertyKey, unknown>;
      copied.add(c);
      cur[key] = c;
      cur = c;
    } else cur = child as Record<PropertyKey, unknown>;
  }
}

/** The `op` of a `transform.filter` entry or the `dir` of a `transform.sort` entry: an enum whose entry is repaired alone. */
function isTransformEntryEnum(path: readonly PropertyKey[]): boolean {
  return (
    path[0] === "transform" &&
    path.length === 4 &&
    typeof path[2] === "number" &&
    ((path[1] === "filter" && path[3] === "op") || (path[1] === "sort" && path[3] === "dir"))
  );
}

/** A chart's `legend` or `grid`: an unknown string there is a value a newer document may use (m7.md §3.2). */
function isChartDecorationEnum(path: readonly PropertyKey[]): boolean {
  return path.length === 2 && path[0] === "props" && (path[1] === "legend" || path[1] === "grid");
}

/**
 * Whether `issue` comes from a newer `when` operator: the unknown `op` itself, or the `value` of the
 * same condition, whose shape may be newer too. The whole `when` is then reported as unknown,
 * unless another condition is broken. `its` are all the issues of that `when`.
 */
function isNewerWhenIssue(raw: unknown, issue: Issue, its: readonly Issue[]): boolean {
  const [top, index, key] = issue.path;
  if (top !== "when" || issue.path.length !== 3) return false;
  if (key === "op") return isUnknownEnumValue(raw, issue);
  return key === "value" && newerWhenOps(raw, its).has(index as PropertyKey);
}

/** The conditions of one `when` whose `op` is a newer one, found once for all its issues. */
const newerOps = new WeakMap<readonly Issue[], Set<PropertyKey | undefined>>();

function newerWhenOps(raw: unknown, its: readonly Issue[]): Set<PropertyKey | undefined> {
  let found = newerOps.get(its);
  if (!found) {
    found = new Set(
      its.filter((o) => o.path[2] === "op" && isNewerWhenIssue(raw, o, its)).map((o) => o.path[1]),
    );
    newerOps.set(its, found);
  }
  return found;
}

/**
 * An `invalid_value` issue on a string for an enum with several members: a value a newer document
 * may use. Inside a union (`when` is one of two shapes) the issue comes wrapped in an
 * `invalid_union`: the value is unknown when every branch rejects the same string field for its
 * own list of values (a `between` with a bad `value` is not: that branch accepts the `op`).
 */
function isUnknownEnumValue(raw: unknown, issue: Issue): boolean {
  if (issue.code === "invalid_value")
    return issue.values.length > 1 && typeof getAt(raw, issue.path) === "string";
  if (issue.code !== "invalid_union") return false;
  const branches = issue.errors as Issue[][];
  const [first, ...rest] = branches;
  if (first === undefined || rest.length === 0) return false;
  return first.some((candidate) => {
    if (candidate.code !== "invalid_value") return false;
    const at = JSON.stringify(candidate.path);
    const values = new Set<unknown>(candidate.values);
    for (const branch of rest) {
      const match = branch.find((i) => i.code === "invalid_value" && JSON.stringify(i.path) === at);
      if (match?.code !== "invalid_value") return false;
      for (const v of match.values) values.add(v);
    }
    return values.size > 1 && typeof getAt(raw, [...issue.path, ...candidate.path]) === "string";
  });
}

/** Deletes a key of an object, or an element of an array (the later elements move up). */
function deleteAt(root: unknown, path: readonly PropertyKey[]): void {
  let cur: unknown = root;
  for (let i = 0; i < path.length - 1; i++) {
    if (!isPlainObject(cur) && !Array.isArray(cur)) return;
    cur = (cur as Record<PropertyKey, unknown>)[path[i] as PropertyKey];
  }
  const last = path[path.length - 1];
  if (isPlainObject(cur)) delete cur[last as string];
  else if (Array.isArray(cur) && typeof last === "number") cur.splice(last, 1);
}

function getAt(root: unknown, path: readonly PropertyKey[]): unknown {
  let cur: unknown = root;
  for (const k of path) {
    if (!isPlainObject(cur) && !Array.isArray(cur)) return undefined;
    cur = (cur as Record<PropertyKey, unknown>)[k];
  }
  return cur;
}

type Repair =
  | { path: PropertyKey[]; action: "delete" }
  | { path: PropertyKey[]; action: "set"; value: unknown };

type RepairMode =
  | "default"
  | "url"
  | "none"
  | "fields"
  | "grid"
  | "switch"
  | "stack"
  | "section"
  | "table"
  | "chart"
  | "kpi"
  | "insight";

/** A container's own optional fields that can be dropped without losing the container. */
const CONTAINER_DROPPABLE = new Set([
  "title",
  "description",
  "dataset",
  "layout",
  "visibility",
  "print",
]);

/**
 * How tolerant mode repairs an issue, if it can: an invalid `format` is dropped (and so is an
 * invalid `sortable` of a dataset column), an invalid cell
 * becomes `null` (missing) and a row that is not an object becomes an empty row. A container
 * (grid, switch, stack, section) also drops its own invalid fields instead of falling back with all
 * its children. A table drops an invalid v0.2 option, which v0.1 ignored altogether. Any block
 * drops an invalid `source`, `footnote`, `transform`, `layout.rowSpan` or `layout.minHeight` (v0.3),
 * or `emptyMessage` (v0.8);
 * a transform costs only the bad entry of its `filter` or `sort` when the bad part is one.
 * A v0.3 display option costs only itself (a table's `groupBy`, `rowDetail`, one conditional
 * format; a chart's `axes`, `referenceLines`, `annotations`, `percentField`, `centerValue`, `alt`,
 * a series' `type` and `axis`; `dataLabels`, `legend`, `grid`; a KPI item's `target` and `sparkline`). The options that already
 * existed in v0.2 keep falling back. An insight drops its `claims` as a whole (v0.6).
 */
function repairOf(path: readonly PropertyKey[], mode: RepairMode): Repair | undefined {
  if (mode === "none") return undefined;
  if (mode === "insight" && path[0] === "props" && path[1] === "claims")
    return { path: ["props", "claims"], action: "delete" };
  // A newer format of a `url` dataset must not be read as the default one: not repaired.
  if (mode === "url" && path[0] === "format") return undefined;
  if (mode === "fields")
    return path.length > 0 ? { path: path.slice(0, 1), action: "delete" } : undefined;
  if (path[0] === "rows" && typeof path[1] === "number") {
    if (path.length === 2) return { path: path.slice(0, 2), action: "set", value: {} };
    return { path: path.slice(0, 3), action: "set", value: null };
  }
  // A `format` field, not a record key that happens to be called "format" (a column of that name in
  // `totalRow.values` or in a subtotal's `values`).
  for (let i = path.length - 1; i >= 0; i--)
    if (path[i] === "format" && path[i - 1] !== "values")
      return { path: path.slice(0, i + 1), action: "delete" };
  // A dataset column's bad `sortable` (v1.0) costs only itself: before v1.0 the key was ignored.
  if (path[0] === "columns" && typeof path[1] === "number" && path[2] === "sortable")
    return { path: path.slice(0, 3), action: "delete" };
  // Every block: a bad caption line (v0.3 `source`, `footnote`), a bad `emptyMessage` (v0.8), a bad
  // `transform` or a bad v0.3 grid hint costs only itself (a container keeps its children).
  // A bad entry of `transform.filter` / `transform.sort` costs only that entry; any other bad part
  // of a transform (`limit`, `pick`, the arrays themselves) costs the whole transform.
  if (
    path[0] === "transform" &&
    (path[1] === "filter" || path[1] === "sort") &&
    typeof path[2] === "number"
  )
    return { path: path.slice(0, 3), action: "delete" };
  // `when` is dropped as a whole: keeping some conditions would show the block at other times.
  if (
    path[0] === "source" ||
    path[0] === "footnote" ||
    path[0] === "emptyMessage" ||
    path[0] === "transform" ||
    path[0] === "when"
  )
    return { path: [path[0]], action: "delete" };
  if (path[0] === "layout" && (path[1] === "rowSpan" || path[1] === "minHeight"))
    return { path: path.slice(0, 2), action: "delete" };
  if (mode === "table") return path[0] === "props" ? repairTableProp(path) : undefined;
  if (mode === "chart") return path[0] === "props" ? repairChartProp(path) : undefined;
  if (mode === "kpi") return path[0] === "props" ? repairKpiProp(path) : undefined;
  if (CONTAINERS.has(mode)) {
    const top = path[0];
    if (typeof top === "string" && CONTAINER_DROPPABLE.has(top))
      return { path: [top], action: "delete" };
    if (top === "props") {
      if (mode === "grid") return { path: ["props"], action: "delete" };
      if (mode === "switch" && (path[1] === "control" || path.length === 1))
        return { path: ["props"], action: "set", value: { control: "tabs" } };
      return { path: path.slice(0, 2), action: "delete" };
    }
  }
  return undefined;
}

/**
 * Drops the smallest invalid part of a table option: `totalRow`, `frozenColumns`, `mobile`, `csv`,
 * `groupBy`, `conditionalFormats`, `sparklines` or `rowDetail`. A conditional format costs only its own entry;
 * a sparkline only its own entry; a subtotal value only itself (so the subtotals keep their positions).
 */
function repairTableProp(path: readonly PropertyKey[]): Repair | undefined {
  switch (path[1]) {
    case "frozenColumns":
    case "mobile":
    case "csv":
    case "rowDetail":
      return { path: path.slice(0, 2), action: "delete" };
    case "conditionalFormats":
    case "sparklines":
      return {
        path: path.slice(0, typeof path[2] === "number" ? 3 : 2),
        action: "delete",
      };
    case "groupBy":
      if (path[2] === "subtotals" && typeof path[3] === "number" && path[4] === "values")
        return path.length > 5
          ? { path: path.slice(0, 6), action: "delete" }
          : { path: path.slice(0, 2), action: "delete" };
      return { path: path.slice(0, 2), action: "delete" };
    case "totalRow":
      if (path[2] === "label") return { path: path.slice(0, 3), action: "delete" };
      if (path[2] === "values" && path.length > 3)
        return { path: path.slice(0, 4), action: "delete" };
      return { path: path.slice(0, 2), action: "delete" };
    default:
      return undefined;
  }
}

const CHART_OPTIONS = new Set([
  "axes",
  "referenceLines",
  "annotations",
  "percentField",
  "centerValue",
  "alt",
  "y",
  "size",
  "pointLabel",
  "conversion",
  "cumulative",
  "totalFlag",
  "crossFilter",
  "dataLabels",
  "legend",
  "grid",
]);

/** Drops an invalid chart display option (v0.3, the column props of v0.4, `crossFilter` of v0.5, the decorations of v0.7), or a series' own `type` / `axis`; not `chartType`, `x` or `series`. */
function repairChartProp(path: readonly PropertyKey[]): Repair | undefined {
  const option = path[1];
  if (typeof option === "string" && CHART_OPTIONS.has(option))
    return { path: path.slice(0, 2), action: "delete" };
  if (
    option === "series" &&
    typeof path[2] === "number" &&
    (path[3] === "type" || path[3] === "axis")
  )
    return { path: path.slice(0, 4), action: "delete" };
  return undefined;
}

/** Drops an invalid KPI `target` or `sparkline` (v0.3); the item keeps its value. */
function repairKpiProp(path: readonly PropertyKey[]): Repair | undefined {
  if (
    path[1] === "items" &&
    typeof path[2] === "number" &&
    (path[3] === "target" || path[3] === "sparkline")
  )
    return { path: path.slice(0, 4), action: "delete" };
  return undefined;
}

function setAt(root: unknown, path: readonly PropertyKey[], value: unknown): void {
  const parent = getAt(root, path.slice(0, -1));
  if (isPlainObject(parent) || Array.isArray(parent))
    (parent as Record<PropertyKey, unknown>)[path[path.length - 1] as PropertyKey] = value;
}

/**
 * `schema.safeParse`, except that too many invalid values are one issue rather than an exception:
 * Zod passes the issues of a nested list or record as call arguments, which the engine limits.
 */
function safely<T>(schema: z.ZodType<T>, value: unknown): z.ZodSafeParseResult<T> {
  try {
    return schema.safeParse(value);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    const message = "has too many invalid values to check";
    const issues = [{ code: "custom", path: [], message }];
    return { success: false, error: { issues } } as unknown as z.ZodSafeParseResult<T>;
  }
}

/**
 * Validates one unit (block, dataset, filter...) with the strict schema.
 * Tolerant mode strips unknown keys and drops invalid `format` fields, then re-validates.
 * Strict mode accepts nothing that the strict schema rejects.
 */
function validateUnit<T>(
  schema: z.ZodType<T>,
  input: unknown,
  strict: boolean,
  mode: RepairMode = "default",
): UnitResult<T> {
  const result: UnitResult<T> = {
    ok: false,
    issues: [],
    ignored: [],
    dropped: [],
    removed: new Map(),
  };
  let current = input;
  let cloned = false;
  const copied = new WeakSet<object>();
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = safely(schema, current);
    if (r.success) {
      result.ok = true;
      result.data = r.data;
      return result;
    }
    const issues = r.error.issues;
    if (strict) {
      result.issues = issues;
      return result;
    }
    const unknown = issues.filter((i) => i.code === "unrecognized_keys");
    const others = issues.filter((i) => i.code !== "unrecognized_keys");
    const repairs = others.map((i) => repairOf(i.path, mode));
    const repairable = repairs.every((p) => p !== undefined);
    if (!repairable) {
      result.issues = others;
      return result;
    }
    if (!cloned) {
      current = shallowCopy(current);
      if (typeof current === "object" && current !== null) copied.add(current);
      cloned = true;
    }
    for (const i of unknown) {
      if (i.code !== "unrecognized_keys") continue;
      for (const key of i.keys) {
        makeWritable(current, [...i.path, key], copied);
        deleteAt(current, [...i.path, key]);
      }
      result.ignored.push({ ...i, path: inputPath(result.removed, i.path) });
    }
    const byPath = new Map<string, { repair: Repair; issues: Issue[] }>();
    others.forEach((issue, n) => {
      const repair = repairs[n] as Repair;
      const k = JSON.stringify(repair.path);
      const e = byPath.get(k) ?? { repair, issues: [] };
      e.issues.push(issue);
      byPath.set(k, e);
    });
    // The issues come in document order. Repair last-first, so that removing an array element does
    // not move the next one to remove. Each path is reported as written in the input (an element
    // removed in this or an earlier pass does not shift the index of the ones after it).
    const entries = [...byPath.values()];
    const batch = entries.map(({ repair, issues: its }) => ({
      path: inputPath(result.removed, repair.path) as DiagnosticPath,
      issues: its.map((i) => ({ ...i, path: inputPath(result.removed, i.path) })),
      // Read before any repair. A plain enum field is dropped as `field_dropped` (as it always was);
      // a value inside a union (a newer `when.op`), the `op` / `dir` of a transform entry (a newer
      // filter op) or a chart's `legend` / `grid` is `unknown_value`: only the smallest part is dropped.
      unknown: its.every(
        (i) =>
          isNewerWhenIssue(current, i, its) ||
          ((i.code === "invalid_union" ||
            isTransformEntryEnum(i.path) ||
            (mode === "chart" && isChartDecorationEnum(i.path))) &&
            isUnknownEnumValue(current, i)),
      ),
    }));
    for (const entry of batch) result.dropped.push(entry);
    for (const [n, { repair }] of [...entries.entries()].reverse()) {
      makeWritable(current, repair.path, copied);
      if (repair.action !== "delete") setAt(current, repair.path, repair.value);
      else {
        deleteAt(current, repair.path);
        // `batch` holds the input path, taken before any repair of this pass.
        const at = (batch[n] as { path: DiagnosticPath }).path;
        const last = at[at.length - 1];
        if (typeof last === "number") {
          const key = JSON.stringify(at.slice(0, -1));
          result.removed.set(
            key,
            [...(result.removed.get(key) ?? []), last].sort((a, b) => a - b),
          );
        }
      }
    }
  }
  result.issues = [];
  return result;
}

function reportRepairs(
  ctx: Ctx,
  base: DiagnosticPath,
  r: UnitResult<unknown>,
  blockId?: string,
  found = ctx.units.get(JSON.stringify(base)),
): void {
  for (const i of r.ignored) {
    if (i.code !== "unrecognized_keys") continue;
    report(
      ctx,
      "unknown_key",
      [...base, ...(i.path as DiagnosticPath)],
      `Unknown key(s) ignored: ${i.keys.join(", ")}`,
      { blockId },
    );
  }
  for (const d of r.dropped) {
    // What a cut left invalid was reported as the cut.
    if (limitBehind(found, d.issues)) continue;
    const what =
      d.path[0] === "rows"
        ? d.path.length === 2
          ? "Invalid row treated as empty"
          : "Invalid cell treated as missing"
        : "Invalid field dropped";
    // A value a newer document may use is `unknown_value`: one inside a union (an unknown
    // `when.op`), the `op` / `dir` of a transform entry (an unknown filter `op`, sort `dir`) or a
    // chart's `legend` / `grid`.
    const code = d.unknown ? "unknown_value" : "field_dropped";
    const issues = writtenIssues(ctx, base, d.issues);
    report(ctx, code, [...base, ...d.path], `${what}: ${describeIssues(issues)}`, { blockId });
  }
}

function strictUnknownKeys(issues: Issue[]): boolean {
  return issues.length > 0 && issues.every((i) => i.code === "unrecognized_keys");
}

// ---------------------------------------------------------------------------
// Document parts
// ---------------------------------------------------------------------------

function parseMeta(ctx: Ctx, raw: unknown, found: CutNode | undefined): Meta {
  const path: DiagnosticPath = ["meta"];
  if (!isPlainObject(raw)) {
    report(ctx, "field_dropped", path, "meta must be an object; using an empty title");
    return { title: "" };
  }
  const current: Record<string, unknown> = { ...raw };
  const copied = new WeakSet<object>();
  for (let attempt = 0; attempt < 8; attempt++) {
    const r = safely(metaSchema, current);
    if (r.success) return r.data;
    // A field that a cut left incomplete goes without a second diagnostic.
    const silent = new Set(
      r.error.issues.filter((i) => limitBehind(found, [i])).map((i) => i.path[0]),
    );
    for (const i of r.error.issues) {
      if (i.code === "unrecognized_keys") {
        const at = i.path as DiagnosticPath;
        for (const k of i.keys) {
          makeWritable(current, [...at, k], copied);
          deleteAt(current, [...at, k]);
        }
        report(
          ctx,
          "unknown_key",
          [...path, ...at],
          `Unknown key(s) ignored: ${i.keys.join(", ")}`,
        );
        continue;
      }
      const key = i.path[0];
      if (key === undefined) continue;
      if (key === "title") {
        current.title = "";
        report(
          ctx,
          "field_dropped",
          [...path, "title"],
          `meta.title is invalid (${i.message}); using an empty title`,
        );
      } else if (silent.has(key)) {
        delete current[key as string];
      } else if (Object.hasOwn(current, key)) {
        // A field with several issues is dropped, and reported, once.
        delete current[key as string];
        report(
          ctx,
          "field_dropped",
          [...path, key as string],
          `meta.${String(key)} dropped: ${i.message}`,
        );
      }
    }
  }
  return { title: typeof current.title === "string" ? current.title : "" };
}

function checkMetaSemantics(ctx: Ctx, meta: Meta): Meta {
  const out = { ...meta };
  if (out.locale !== undefined) {
    try {
      Intl.getCanonicalLocales(out.locale);
    } catch {
      report(
        ctx,
        "locale_invalid",
        ["meta", "locale"],
        `meta.locale "${out.locale}" is not a valid BCP 47 tag; ignored`,
      );
      delete out.locale;
    }
  }
  if (out.timezone !== undefined && validTimeZone(out.timezone) === undefined) {
    report(
      ctx,
      "timezone_invalid",
      ["meta", "timezone"],
      `meta.timezone "${out.timezone}" is not a known IANA time zone; using UTC`,
    );
    delete out.timezone;
  }
  if (out.period !== undefined) {
    const { from, to } = out.period;
    const bad = [from, to].find((d) => !isCellValueValid("date", d));
    const problem =
      bad !== undefined ? `"${bad}" is not a date` : from > to ? "from is after to" : undefined;
    if (problem) {
      report(ctx, "period_invalid", ["meta", "period"], `meta.period: ${problem}; ignored`);
      delete out.period;
    }
  }
  return out;
}

/** Repaired in both modes, like `meta`: a bad option costs only itself. */
function parseReport(ctx: Ctx, written: unknown): ReportOptions | undefined {
  const { value: raw, found } = bounded(ctx, written, ["report"]);
  if (raw === undefined) return undefined;
  const r = validateUnit(reportSchema, raw, false, "fields");
  if (!r.ok) {
    if (!limitBehind(found, r.issues))
      report(ctx, "field_dropped", ["report"], `report dropped: ${describeIssues(r.issues)}`);
    return undefined;
  }
  reportRepairs(ctx, ["report"], r);
  return r.data;
}

/**
 * Repaired in both modes, like `report`, but field by field: an invalid `palette` (a colour that
 * is not `#rgb` / `#rrggbb`, more than 12 colours) or `colorScheme` costs only itself. A preset or
 * scheme a newer document may use is `unknown_value`; anything else is `field_dropped`.
 */
function parseTheme(ctx: Ctx, written: unknown): DocumentTheme | undefined {
  const { value: raw, found } = bounded(ctx, written, ["theme"]);
  if (raw === undefined) return undefined;
  const path: DiagnosticPath = ["theme"];
  if (!isPlainObject(raw)) {
    report(ctx, "field_dropped", path, "theme must be an object; ignored");
    return undefined;
  }
  const unknownKeys = Object.keys(raw).filter((k) => k !== "palette" && k !== "colorScheme");
  if (unknownKeys.length > 0)
    report(ctx, "unknown_key", path, `Unknown key(s) ignored: ${unknownKeys.join(", ")}`);
  const out: DocumentTheme = {};
  if (raw.palette !== undefined) {
    const r = safely(paletteSchema, raw.palette);
    if (r.success) out.palette = r.data;
    else if (!limitBehind(found, r.error.issues, ["palette"])) {
      report(
        ctx,
        typeof raw.palette === "string" ? "unknown_value" : "field_dropped",
        [...path, "palette"],
        `theme.palette dropped: ${describeIssues(r.error.issues)}`,
      );
    }
  }
  if (raw.colorScheme !== undefined) {
    const r = safely(colorSchemeSchema, raw.colorScheme);
    if (r.success) out.colorScheme = r.data;
    else
      report(
        ctx,
        typeof raw.colorScheme === "string" ? "unknown_value" : "field_dropped",
        [...path, "colorScheme"],
        `theme.colorScheme dropped: ${describeIssues(r.error.issues)}`,
      );
  }
  return out;
}

const DATASET_SCHEMAS = {
  inline: inlineDatasetSchema,
  ref: refDatasetSchema,
  url: urlDatasetSchema,
} as const;

/**
 * `z.record` skips a "__proto__" key, which is a legal column key, so the schema never sees that cell.
 * It is checked here, and what is wrong with it is added to the dataset's result in the form the
 * schema gives for any other column: invalid in strict mode, else a dropped cell.
 */
function checkProtoCells<T>(result: UnitResult<T>, raw: unknown, strict: boolean): UnitResult<T> {
  const rows = isPlainObject(raw) ? raw.rows : undefined;
  if (!Array.isArray(rows)) return result;
  const bad = rows.flatMap((row: unknown, i) => {
    if (!isPlainObject(row) || !Object.hasOwn(row, "__proto__")) return [];
    const cell = cellSchema.safeParse(Object.getOwnPropertyDescriptor(row, "__proto__")?.value);
    if (cell.success) return [];
    const path = ["rows", i, "__proto__"];
    const issues = cell.error.issues.map((issue) => ({ ...issue, path: [...path, ...issue.path] }));
    return [{ path, issues, unknown: false }];
  });
  if (bad.length === 0) return result;
  if (strict)
    return { ...result, ok: false, issues: [...result.issues, ...bad.flatMap((b) => b.issues)] };
  return { ...result, dropped: [...result.dropped, ...bad] };
}

/**
 * The valid "__proto__" cell of each inline row (see `checkProtoCells`) is put back as an own
 * property (`Object.defineProperty`: the prototype is not touched).
 */
function restoreRowValues(
  rows: readonly Record<string, unknown>[],
  written: unknown,
  removed: RemovedElements,
): void {
  if (!Array.isArray(written)) return;
  const gone = removed.get(JSON.stringify(["rows"]));
  rows.forEach((row, i) => {
    const raw: unknown = written[inputIndex(gone, i)];
    if (!isPlainObject(raw) || !Object.hasOwn(raw, "__proto__")) return;
    const cell = cellSchema.safeParse(Object.getOwnPropertyDescriptor(raw, "__proto__")?.value);
    if (!cell.success) return;
    Object.defineProperty(row, "__proto__", {
      value: cell.data,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  });
}

/** Sets one flag of `truncated.datasets` for `id`. */
function markCut(ctx: Ctx, id: string, what: "rows" | "values"): void {
  const entry = ctx.truncated.datasets.get(id) ?? { rows: false, values: false };
  entry[what] = true;
  ctx.truncated.datasets.set(id, entry);
}

const columnKey = (column: unknown): unknown => (isPlainObject(column) ? column.key : undefined);

/**
 * The first `maxColumnsPerDataset` columns, and no cells of the others: Zod would report those as
 * if they were in use.
 */
function cutColumns(ctx: Ctx, key: string, raw: Record<string, unknown>): Record<string, unknown> {
  const { columns, rows } = raw;
  const most = ctx.limits.maxColumnsPerDataset;
  if (!Array.isArray(columns) || columns.length <= most) return raw;
  markCut(ctx, key, "values");
  report(
    ctx,
    "dataset_columns_truncated",
    ["datasets", key, "columns"],
    `Dataset "${key}" has ${columns.length} columns; only the first ${most} are used`,
  );
  const kept = columns.slice(0, most);
  const used = new Set(kept.map(columnKey));
  const gone = columns
    .slice(most)
    .map(columnKey)
    .filter((k): k is string => typeof k === "string" && !used.has(k));
  const goneKeys = new Set(gone);
  ctx.cutColumns.set(key, goneKeys);
  if (!Array.isArray(rows) || gone.length === 0) return { ...raw, columns: kept };
  const trimmed = rows.map((row: unknown) =>
    isPlainObject(row)
      ? Object.fromEntries(Object.entries(row).filter(([k]) => !goneKeys.has(k)))
      : row,
  );
  return { ...raw, columns: kept, rows: trimmed };
}

/** The rows of an inline dataset within the limits (`cutRows`), reported. */
function cutDatasetRows(
  ctx: Ctx,
  key: string,
  raw: Record<string, unknown>,
): Record<string, unknown> {
  const { columns, rows } = raw;
  if (raw.type !== "inline" || !Array.isArray(columns) || !Array.isArray(rows)) return raw;
  const keys = columns.flatMap((c: unknown) =>
    isPlainObject(c) && typeof c.key === "string" ? [c.key] : [],
  );
  const cut = cutRows(rows, keys, ctx.limits);
  if (cut.rows === rows) return raw;
  if (cut.omitted > 0) {
    markCut(ctx, key, "rows");
    report(
      ctx,
      "dataset_rows_truncated",
      ["datasets", key, "rows"],
      `Dataset "${key}" has ${rows.length} rows; only the first ${rows.length - cut.omitted} are used`,
    );
  }
  if (cut.blanked > 0) {
    markCut(ctx, key, "values");
    for (const cell of cut.blankedCells)
      report(
        ctx,
        "string_too_long",
        ["datasets", key, "rows", cell.row, cell.key],
        `Text over ${ctx.limits.maxStringLength} characters treated as missing`,
      );
    if (cut.blanked > cut.blankedCells.length)
      ctx.unreported.push({
        path: ["datasets", key],
        code: "string_too_long",
        count: cut.blanked - cut.blankedCells.length,
      });
  }
  return { ...raw, rows: cut.rows };
}

function parseDataset(ctx: Ctx, key: string, written: unknown, meta: Meta): DatasetEntry {
  const path: DiagnosticPath = ["datasets", key];
  const limited = isPlainObject(written)
    ? cutDatasetRows(ctx, key, cutColumns(ctx, key, written))
    : written;
  const { value: raw, found } = bounded(ctx, limited, path, DATASET_RULES);
  const overLimit = (reason: DiagnosticCode): DatasetEntry => ({
    status: "invalid",
    reason,
    message: `Dataset "${key}" is over a size limit`,
  });
  const typeCut = found && childOf(found, "type")?.cut;
  if (typeCut) return overLimit(CUT_CODES[typeCut]);
  if (!isPlainObject(raw) || typeof raw.type !== "string") {
    const message = `Dataset "${key}" must be an object with a "type"`;
    report(ctx, "dataset_invalid", path, message);
    return { status: "invalid", reason: "dataset_invalid", message };
  }
  const type = raw.type;
  if (!(DATASET_TYPES as readonly string[]).includes(type)) {
    const message = `Unknown dataset type "${type}" in "${key}"`;
    report(ctx, "unknown_dataset_type", [...path, "type"], message);
    return { status: "invalid", reason: "unknown_dataset_type", message };
  }
  const schema = DATASET_SCHEMAS[type as keyof typeof DATASET_SCHEMAS] as z.ZodType<Dataset>;
  const validated = validateUnit(schema, raw, ctx.strict, type === "url" ? "url" : "default");
  const r = type === "inline" ? checkProtoCells(validated, raw, ctx.strict) : validated;
  if (!r.ok || !r.data) {
    const limit = limitBehind(found, r.issues);
    if (limit) return overLimit(limit);
    const issues = writtenIssues(ctx, path, r.issues);
    const message = `Dataset "${key}" is invalid: ${describeIssues(issues)}`;
    const enumOnly = r.issues.length > 0 && r.issues.every((i) => isUnknownEnumValue(raw, i));
    const reason: DiagnosticCode = strictUnknownKeys(r.issues)
      ? "unknown_key"
      : enumOnly
        ? "unknown_value"
        : "dataset_invalid";
    const entry: DatasetEntry = { status: "invalid", reason, message };
    const urlInvalid = type === "url" && reason === "dataset_invalid";
    if (urlInvalid) ctx.invalidUrlDatasets.add(entry);
    if (reason === "unknown_key")
      reportUnknownKeys(ctx, path, r.issues, `Dataset "${key}"`, undefined);
    else report(ctx, reason, path, message, urlInvalid ? { forward: true } : {});
    return entry;
  }
  reportRepairs(ctx, path, r);
  const dataset = r.data;
  if (dataset.type === "inline") restoreRowValues(dataset.rows, raw.rows, r.removed);
  const seen = new Set<string>();
  for (const [i, col] of dataset.columns.entries()) {
    if (seen.has(col.key)) {
      const message = `Dataset "${key}" declares column "${col.key}" more than once`;
      const entry: DatasetEntry = { status: "invalid", reason: "dataset_invalid", message };
      if (dataset.type === "url") ctx.invalidUrlDatasets.add(entry);
      report(ctx, "dataset_invalid", [...path, "columns", i, "key"], message, {
        category: "semantic",
        forward: dataset.type === "url",
      });
      return entry;
    }
    seen.add(col.key);
  }
  for (const [i, col] of dataset.columns.entries()) {
    if (col.format) {
      const f = checkFormat(ctx, col.format, [...path, "columns", i, "format"], {
        currency: meta.currency,
        columnType: col.type,
      });
      if (f) col.format = f;
      else delete col.format;
    }
  }
  return { status: "ok", dataset };
}

function checkFormat(
  ctx: Ctx,
  format: Format,
  path: DiagnosticPath,
  fctx: { currency?: string | undefined; columnType?: string | undefined },
  blockId?: string,
): Format | undefined {
  let f = format;
  if (fctx.columnType === "date" && f.timeStyle !== undefined) {
    // Only the offending key is ignored (ADR 0002 B); the rest of the format still applies.
    const { timeStyle: _ignored, ...rest } = f;
    f = rest;
    report(
      ctx,
      "format_combination",
      [...path, "timeStyle"],
      "timeStyle is not allowed on a date column; ignored",
      { blockId },
    );
  }
  if (f.style === "unit" && f.unit !== undefined && !isSupportedUnit(f.unit)) {
    // Depends on the running Intl engine, so it is never an error, even in strict mode.
    report(
      ctx,
      "format_combination",
      [...path, "unit"],
      `unit "${f.unit}" is not supported by this Intl engine; the format is dropped`,
      { blockId, severity: "warning" },
    );
    return undefined;
  }
  const problems = checkFormatCombination(f, fctx);
  for (const problem of problems) {
    report(
      ctx,
      "format_combination",
      path,
      `${problem}; the format is dropped and the default format is used`,
      { blockId },
    );
  }
  return problems.length > 0 ? undefined : f;
}

function parseFilters(ctx: Ctx, raw: unknown, datasets: Record<string, DatasetEntry>): Filter[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    report(ctx, "filter_invalid", ["filters"], "filters must be an array; ignored");
    return [];
  }
  const parsed: ParsedFilter[] = [];
  const most = ctx.limits.maxFilters;
  if (raw.length > most) {
    ctx.truncated.filters += raw.length - most;
    report(
      ctx,
      "filters_limit_exceeded",
      ["filters"],
      `${raw.length} filters; only the first ${most} are used`,
    );
  }
  raw.slice(0, most).forEach((written, i) => {
    const path: DiagnosticPath = ["filters", i];
    const { value: f, found } = bounded(ctx, written, path, FILTER_RULES);
    const input = dropMalformedDefault(f);
    const r = validateUnit(filterSchema, input, ctx.strict, "none");
    if (!r.ok || !r.data) {
      if (limitBehind(found, r.issues)) {
        ctx.truncated.filters++;
        return;
      }
      if (strictUnknownKeys(r.issues))
        reportUnknownKeys(ctx, path, r.issues, `Filter ${i}`, undefined);
      else {
        const issues = writtenIssues(ctx, path, r.issues);
        report(ctx, "filter_invalid", path, `Filter dropped: ${describeIssues(issues)}`);
      }
      return;
    }
    reportRepairs(ctx, path, r);
    if (lostChoices(written, f, r.data)) {
      ctx.truncated.filters++;
      return;
    }
    // The ids of the filters a repeat adds to its queries. The filter is kept here; `parse` removes
    // it if it is the id of a repeat of this document.
    if (r.data.id.startsWith("repeat:")) {
      report(
        ctx,
        "filter_id_reserved",
        [...path, "id"],
        `Filter id "${r.data.id}" is reserved: ids starting with "repeat:" are for repeat blocks`,
      );
    }
    const defaultCut = found !== undefined && childOf(found, "defaultValue") !== undefined;
    parsed.push({ filter: r.data, path, defaultInvalid: input !== f, defaultCut });
  });
  return checkFilters(ctx, parsed, datasets);
}

/**
 * Whether the limits took every written choice of a select. An empty list would read as none
 * written, and offer the values of the data instead.
 */
function lostChoices(written: unknown, bounded: unknown, filter: Filter): boolean {
  if (filter.type !== "select" && filter.type !== "multi_select") return false;
  const count = (raw: unknown) =>
    isPlainObject(raw) && Array.isArray(raw.options) ? raw.options.length : 0;
  return count(written) > 0 && count(bounded) === 0;
}

interface ParsedFilter {
  filter: Filter;
  path: DiagnosticPath;
  /** The written default was not a `FilterValue` and is already removed. */
  defaultInvalid: boolean;
  /** A limit removed the written default. */
  defaultCut: boolean;
}

/** How many entries of the `transform.filter` of a block the limits removed. */
function lostConditions(written: unknown, bounded: unknown): number {
  const count = (raw: unknown) => {
    const entries = getAt(raw, ["transform", "filter"]);
    return Array.isArray(entries) ? entries.length : 0;
  };
  return count(written) - count(bounded);
}

/**
 * A default that is not a `FilterValue` costs only itself, in both modes: the filter is kept.
 * Returns `raw` itself when there is nothing to remove.
 */
function dropMalformedDefault(raw: unknown): unknown {
  if (!isPlainObject(raw) || raw.defaultValue === undefined) return raw;
  if (safely(filterValueSchema, raw.defaultValue).success) return raw;
  const { defaultValue: _ignored, ...rest } = raw;
  return rest;
}

/**
 * A custom block's schema is the host's code: one that throws fails its own block like an invalid
 * value. Only its `safeParse` is caught, so errors of this library are not swallowed.
 */
function guarded(schema: z.ZodType): z.ZodType {
  const safeParse = (value: unknown) => {
    try {
      return schema.safeParse(value);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "unknown error";
      const message = `the props schema threw: ${reason}`;
      return { success: false, error: { issues: [{ code: "custom", path: [], message }] } };
    }
  };
  return { safeParse } as unknown as z.ZodType;
}

/** Semantic checks over the filters (ADR 0002 D-5). */
function checkFilters(
  ctx: Ctx,
  parsed: readonly ParsedFilter[],
  datasets: Record<string, DatasetEntry>,
): Filter[] {
  const counts = new Map<string, number>();
  for (const { filter } of parsed) counts.set(filter.id, (counts.get(filter.id) ?? 0) + 1);

  const out: Filter[] = [];
  for (const { filter, path, defaultInvalid, defaultCut } of parsed) {
    if ((counts.get(filter.id) ?? 0) > 1) {
      report(
        ctx,
        "filter_duplicate_id",
        [...path, "id"],
        `Filter id "${filter.id}" is used more than once; the filter is ignored`,
      );
      continue;
    }
    const { bindings, overLimit } = usableBindings(ctx, filter, path, datasets);
    // Also when other bindings are left, or only the default is gone: some data is shown unfiltered.
    const counted = overLimit || (defaultCut && bindings.length > 0);
    if (counted) ctx.truncated.filters++;
    // A filter written without bindings is kept; one that lost them all has nothing to filter.
    if (bindings.length === 0 && filter.bindings.length > 0) continue;
    filter.bindings = bindings;
    const most = ctx.limits.maxOptionsPerFilter;
    if (hasMoreChoicesThan(filter, datasets, most)) {
      if (!counted) ctx.truncated.filters++;
      report(
        ctx,
        "filter_options_limit_exceeded",
        path,
        `Filter "${filter.id}" has more than ${most} choices; it cannot be used`,
      );
      continue;
    }
    // Default problems are reported only from here on: a dropped filter has no default to ignore.
    if (defaultInvalid)
      report(
        ctx,
        "filter_default_invalid",
        [...path, "defaultValue"],
        "defaultValue must be a string, an array of strings or { from, to }; ignored",
      );
    if (filter.defaultValue !== undefined) {
      const problem = defaultValueProblem(filter, filter.defaultValue);
      if (problem) {
        report(
          ctx,
          "filter_default_invalid",
          [...path, "defaultValue"],
          `Filter "${filter.id}": ${problem}; defaultValue ignored`,
          { category: "semantic" },
        );
        delete filter.defaultValue;
      } else if (!counted && defaultLeftTheChoices(ctx, filter, datasets)) ctx.truncated.filters++;
    }
    out.push(filter);
  }
  return out;
}

/**
 * Whether the default is not one of the choices read from rows that a limit cut: the renderer will
 * ignore it. Whether the removed rows held it is not known any more.
 */
function defaultLeftTheChoices(
  ctx: Ctx,
  filter: Filter,
  datasets: Record<string, DatasetEntry>,
): boolean {
  if (filter.options?.length) return false;
  if (!filter.bindings.some((b) => ctx.truncated.datasets.has(b.dataset))) return false;
  return checkFilterValue(withChoices(filter, datasets), filter.defaultValue).value === undefined;
}

interface CheckedBinding {
  binding: Filter["bindings"][number];
  /** Its place in the written list. */
  at: number;
  source?: Dataset["type"];
  problem?: string;
}

function usableBindings(
  ctx: Ctx,
  filter: Filter,
  path: DiagnosticPath,
  datasets: Record<string, DatasetEntry>,
): { bindings: Filter["bindings"]; overLimit: boolean } {
  // Whether a binding goes because a limit took its column or its dataset.
  let overLimit = false;
  // The same dataset and field twice filter no more than once.
  const distinct = new Map<string, { binding: Filter["bindings"][number]; at: number }>();
  filter.bindings.forEach((binding, at) => {
    const key = JSON.stringify([binding.dataset, binding.field]);
    if (!distinct.has(key)) distinct.set(key, { binding, at });
  });
  // The columns of each dataset, by key: a filter may bind every column of a wide dataset.
  const columnsOf = new Map<string, Map<string, Column>>();
  const columnOf = (name: string, { columns }: Dataset, field: string): Column | undefined => {
    let byKey = columnsOf.get(name);
    if (!byKey) columnsOf.set(name, (byKey = new Map(columns.map((c) => [c.key, c]))));
    return byKey.get(field);
  };
  const checked = [...distinct.values()].map(({ binding, at }): CheckedBinding => {
    const name = binding.dataset;
    const entry = Object.hasOwn(datasets, name) ? datasets[name] : undefined;
    if (!entry) return { binding, at, problem: `dataset "${name}" is not defined` };
    if (entry.status === "invalid") {
      overLimit ||= LIMIT_REASONS.has(entry.reason);
      return { binding, at, problem: `dataset "${name}" cannot be used` };
    }
    const ds = entry.dataset;
    const column = columnOf(name, ds, binding.field);
    if (!column) {
      overLimit ||= ctx.cutColumns.get(name)?.has(binding.field) ?? false;
      return { binding, at, problem: `dataset "${name}" has no column "${binding.field}"` };
    }
    const problem = bindingProblem(filter, column);
    return problem ? { binding, at, problem } : { binding, at, source: ds.type };
  });
  // Without written options the choices come from the data, which only an inline dataset carries.
  const needsRows =
    (filter.type === "select" || filter.type === "multi_select") && !filter.options?.length;
  if (needsRows && !checked.some((c) => c.source === "inline")) {
    for (const c of checked)
      if (c.source === "ref" || c.source === "url")
        c.problem = "a filter without options needs a binding to an inline dataset";
  }
  const out: Filter["bindings"] = [];
  for (const { binding, at, problem } of checked) {
    if (problem === undefined) out.push(binding);
    else
      report(
        ctx,
        "filter_binding_invalid",
        [...path, "bindings", at],
        `Filter "${filter.id}": ${problem}; the binding is ignored`,
      );
  }
  return { bindings: out, overLimit };
}

// ---------------------------------------------------------------------------
// Block tree
// ---------------------------------------------------------------------------

const KNOWN_BLOCKS = new Set<string>(BLOCK_TYPES);
const ENVELOPE_KEYS = new Set(Object.keys(envelopeSchema.shape));
const CONTAINERS = new Set<string>(CONTAINER_TYPES);
const ROOTS = new Set<string>(ROOT_TYPES);
const REPAIR_MODES: Partial<Record<BlockType, RepairMode>> = {
  grid: "grid",
  switch: "switch",
  stack: "stack",
  section: "section",
  table: "table",
  chart: "chart",
  kpi_grid: "kpi",
  insight: "insight",
};
/** The block types `repeat.props.template` can be. */
const TEMPLATE_TYPES = new Set<string>(["chart", "table", "custom"] satisfies BlockType[]);

/**
 * `z.record` skips a "__proto__" key, which is a legal column key, so the values are rebuilt from
 * the input's own keys. In `totalRow` and in a subtotal, other invalid values are already gone (and
 * reported) at this point.
 */
function rebuildValues(
  ctx: Ctx,
  written: Record<string, unknown>,
  path: DiagnosticPath,
  blockId: string,
): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(written)) {
    if (totalValueSchema.safeParse(value).success)
      Object.defineProperty(values, key, {
        value,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    else if (key === "__proto__")
      report(
        ctx,
        "field_dropped",
        [...path, key],
        "Invalid field dropped: expected a string, a number or null",
        { blockId },
      );
  }
  return values;
}

/** Restores the `__proto__` column in `totalRow.values` and in every `groupBy.subtotals[].values`. */
function restoreTotalValues(
  ctx: Ctx,
  raw: unknown,
  data: Record<string, unknown>,
  path: DiagnosticPath,
): void {
  const blockId = data.id as string;
  const totalRow = getAt(data, ["props", "totalRow"]);
  const written = getAt(raw, ["props", "totalRow", "values"]);
  if (isPlainObject(totalRow) && isPlainObject(written))
    totalRow.values = rebuildValues(
      ctx,
      written,
      [...path, "props", "totalRow", "values"],
      blockId,
    );

  // An invalid subtotal value is dropped on its own, like one in `totalRow`: the subtotal keeps its
  // place in the list, so the parsed and the written lists line up by index. (When the whole
  // `groupBy` is dropped, `getAt` finds nothing and there is nothing to rebuild.)
  const subtotals = getAt(data, ["props", "groupBy", "subtotals"]);
  const writtenSubtotals = getAt(raw, ["props", "groupBy", "subtotals"]);
  if (!Array.isArray(subtotals) || !Array.isArray(writtenSubtotals)) return;
  subtotals.forEach((subtotal, i) => {
    const values = getAt(writtenSubtotals, [i, "values"]);
    if (isPlainObject(subtotal) && isPlainObject(values))
      subtotal.values = rebuildValues(
        ctx,
        values,
        [...path, "props", "groupBy", "subtotals", i, "values"],
        blockId,
      );
  });
}

function invalidNode(
  ctx: Ctx,
  raw: unknown,
  path: DiagnosticPath,
  reason: DiagnosticCode,
  message: string,
  diagPath: DiagnosticPath | null = path,
): InvalidBlockNode {
  const node: InvalidBlockNode = { status: "invalid", path: pathToString(path), reason, message };
  let blockId: string | undefined;
  if (isPlainObject(raw)) {
    if (typeof raw.id === "string" && raw.id !== "") node.id = blockId = raw.id;
    if (typeof raw.type === "string") node.type = raw.type;
    if (typeof raw.title === "string") node.title = raw.title;
    if (isPlainObject(raw.props) && typeof raw.props.numbered === "boolean")
      node.numbered = raw.props.numbered;
  }
  if (diagPath !== null) report(ctx, reason, diagPath, message, { blockId });
  return node;
}

/** Strict mode: one `unknown_key` error per object that holds unknown keys, at that object's path (as in tolerant mode). */
function reportUnknownKeys(
  ctx: Ctx,
  base: DiagnosticPath,
  issues: readonly Issue[],
  what: string,
  blockId: string | undefined,
): void {
  for (const i of issues) {
    if (i.code !== "unrecognized_keys") continue;
    report(
      ctx,
      "unknown_key",
      [...base, ...(i.path as DiagnosticPath)],
      `${what}: unknown key(s) ${i.keys.join(", ")}`,
      { blockId },
    );
  }
}

/** Nesting deeper than this is treated as an invalid block, so that parsing never overflows the stack. */
export const MAX_NESTING_DEPTH = 32;

/** The first of `root`, `root-2`, … that no block or repeat template in the tree is written with. */
function freeRootId(root: unknown): string {
  const taken = new Set<unknown>();
  const seen = new Set<object>();
  const pending = [root];
  while (pending.length > 0) {
    const block = pending.pop();
    if (!isPlainObject(block) || seen.has(block)) continue;
    seen.add(block);
    taken.add(block.id);
    if (isPlainObject(block.props)) pending.push(block.props.template);
    if (Array.isArray(block.children)) for (const child of block.children) pending.push(child);
  }
  let id = "root";
  for (let n = 2; taken.has(id); n++) id = `root-${n}`;
  return id;
}

function walk(
  ctx: Ctx,
  written: unknown,
  path: DiagnosticPath,
  depth = 0,
  isTemplate = false,
): BlockNode {
  const isRoot = path.length === 1;
  if (!isTemplate) ctx.blocks++;
  if (isPlainObject(written) && ctx.ancestors.has(written)) {
    // No id: it is its ancestor's, and the ancestor is not a duplicate of itself.
    return invalidNode(
      ctx,
      { type: written.type },
      path,
      "value_too_deep",
      "A block contains itself",
    );
  }
  const { value: bound, found } = bounded(
    ctx,
    written,
    path,
    blockRules(isPlainObject(written) ? written.type : undefined),
  );
  // Without the root there is no document, so a cut `id` of the root gets a stand-in.
  const idCut = found && childOf(found, "id")?.cut;
  const standIn = isRoot && idCut !== undefined && isPlainObject(bound);
  const raw = standIn ? { ...bound, id: freeRootId(written) } : bound;
  if (depth > ctx.limits.maxDepth) {
    // Over what the parser ever reads it is an invalid block; over a host's lower limit, the limit.
    return invalidNode(
      ctx,
      raw,
      path,
      ctx.limits.maxDepth < MAX_NESTING_DEPTH ? "value_too_deep" : "block_invalid",
      `Blocks are nested more than ${ctx.limits.maxDepth} levels deep`,
    );
  }
  const envelopeCut = (standIn ? undefined : idCut) ?? (found && childOf(found, "type")?.cut);
  if (envelopeCut) {
    const code = CUT_CODES[envelopeCut];
    return invalidNode(ctx, raw, path, code, "A block is over a size limit", null);
  }
  if (
    !isPlainObject(raw) ||
    typeof raw.id !== "string" ||
    raw.id === "" ||
    typeof raw.type !== "string"
  ) {
    return invalidNode(
      ctx,
      raw,
      path,
      "block_envelope_invalid",
      'A block must be an object with a non-empty string "id" and a string "type"',
    );
  }
  const type = raw.type;
  if (!KNOWN_BLOCKS.has(type)) {
    return invalidNode(ctx, raw, path, "unknown_block_type", `Unknown block type "${type}"`);
  }
  if (isRoot && !ROOTS.has(type)) {
    return invalidNode(
      ctx,
      raw,
      path,
      "root_not_container",
      `The root must be grid or switch, got "${type}"`,
    );
  }
  const schema = nodeSchemas[type as BlockType] as unknown as z.ZodType<Record<string, unknown>>;
  const r = validateUnit(schema, raw, ctx.strict, REPAIR_MODES[type as BlockType] ?? "default");
  if (!r.ok || !r.data) {
    const limit = limitBehind(found, r.issues);
    if (limit)
      return invalidNode(ctx, raw, path, limit, `Block "${raw.id}" is over a size limit`, null);
    // An enum value we do not know (a newer document) is a warning; a missing field is an error.
    const enumOnly =
      r.issues.length > 0 &&
      r.issues.every((i) => isNewerWhenIssue(raw, i, r.issues) || isUnknownEnumValue(raw, i));
    const unknownOnly = strictUnknownKeys(r.issues);
    const code: DiagnosticCode = unknownOnly
      ? "unknown_key"
      : enumOnly
        ? "unknown_value"
        : "block_invalid";
    const issues = writtenIssues(ctx, path, r.issues);
    const message = `Block "${raw.id}" (${type}) is invalid: ${describeIssues(issues)}`;
    if (!unknownOnly) return invalidNode(ctx, raw, path, code, message);
    reportUnknownKeys(ctx, path, r.issues, `Block "${raw.id}" (${type})`, raw.id);
    return invalidNode(ctx, raw, path, code, message, null);
  }
  reportRepairs(ctx, path, r, raw.id);
  const { children: rawChildren, ...data } = r.data;
  for (const key of ["filter", "sort"]) {
    const entries = getAt(data, ["transform", key]);
    if (!Array.isArray(entries)) continue;
    const gone = r.removed.get(JSON.stringify(["transform", key]));
    entries.forEach((entry, i) => {
      if (typeof entry === "object" && entry !== null)
        ctx.ruleIndex.set(entry, inputIndex(gone, i));
    });
  }
  if (type === "table") {
    restoreTotalValues(ctx, raw, data, path);
    for (const key of ["conditionalFormats", "sparklines"]) {
      const rules = getAt(data, ["props", key]);
      if (!Array.isArray(rules)) continue;
      const gone = r.removed.get(JSON.stringify(["props", key]));
      rules.forEach((rule, i) => {
        if (typeof rule === "object" && rule !== null) ctx.ruleIndex.set(rule, inputIndex(gone, i));
      });
    }
  }

  if (type === "custom") {
    const name = data.name as string;
    const def = ctx.registry.get(name);
    if (!def && !ctx.keepUnregistered) {
      return invalidNode(
        ctx,
        raw,
        path,
        "unknown_custom_block",
        `Custom block "${name}" is not registered`,
      );
    }
    const p = def && validateUnit(guarded(def.props), data.props, ctx.strict, "none");
    if (p && !p.ok) {
      const limit = limitBehind(found, p.issues, ["props"]);
      if (limit)
        return invalidNode(ctx, raw, path, limit, `Custom block "${name}" is over a limit`, null);
      const issues = writtenIssues(ctx, [...path, "props"], p.issues);
      const message = `Custom block "${name}" has invalid props: ${describeIssues(issues)}`;
      if (!strictUnknownKeys(p.issues))
        return invalidNode(ctx, raw, path, "block_invalid", message, [...path, "props"]);
      reportUnknownKeys(ctx, [...path, "props"], p.issues, `Custom block "${name}" props`, raw.id);
      return invalidNode(ctx, raw, path, "unknown_key", message, null);
    }
    if (p) {
      // The cuts are the block's, and the props are one key down.
      reportRepairs(ctx, [...path, "props"], p, raw.id, found && childOf(found, "props"));
      data.props = p.data;
    }
  }

  // Its rows are shown without the condition.
  if (found) ctx.truncated.filters += lostConditions(written, raw);

  if (type === "repeat") {
    const failed = walkTemplate(ctx, raw, data, path, depth);
    if (failed) return failed;
  }
  if (type === "insight") {
    const insight = data as unknown as Extract<Block, { type: "insight" }>;
    limitClaims(ctx, insight, path);
    reportInsightItems(ctx, insight, path);
  }

  const children: BlockNode[] = [];
  if (Array.isArray(rawChildren)) {
    const self = written as object;
    ctx.ancestors.add(self);
    rawChildren.forEach((child, i) => {
      if (ctx.blocks < ctx.limits.maxBlocks)
        children.push(walk(ctx, child, [...path, "children", i], depth + 1));
      else if (ctx.truncated.blocks < MAX_COUNTED)
        ctx.truncated.blocks += countBlocks(child, MAX_COUNTED - ctx.truncated.blocks);
    });
    ctx.ancestors.delete(self);
  }
  return { status: "ok", path: pathToString(path), block: data as unknown as Block, children };
}

/**
 * `maxRepeatInstances` is written into the block: everything that expands a repeat reads `max`.
 * Reported when the document asks for more: by its `max`, or, without one, by the values known here.
 */
function limitReplicas(ctx: Ctx, block: RepeatBlock, dataset: Dataset, path: DiagnosticPath): void {
  const written = block.props.max;
  const max = repeatMax(written, ctx.limits);
  if (max >= (written ?? DEFAULT_REPEAT_MAX)) return;
  const known = expandRepeat(block, dataset);
  block.props.max = max;
  if (written === undefined && (known === "pending" || known.replicas.length <= max)) return;
  report(
    ctx,
    "repeat_limit_exceeded",
    [...path, "props", "max"],
    `Repeat "${block.id}" draws at most ${max} replicas`,
    { blockId: block.id },
  );
}

function limitClaims(
  ctx: Ctx,
  block: Extract<Block, { type: "insight" }>,
  path: DiagnosticPath,
): void {
  const most = ctx.limits.maxClaimsPerInsight;
  const { claims } = block.props;
  if (claims === undefined || claims.length <= most) return;
  block.props.claims = claims.slice(0, most);
  report(
    ctx,
    "claims_limit_exceeded",
    [...path, "props", "claims"],
    `Insight "${block.id}" has ${claims.length} claims; only the first ${most} are checked`,
    { blockId: block.id },
  );
}

/** The renderer leaves out the rest: the document keeps every item, so that editing it loses none. */
function reportInsightItems(
  ctx: Ctx,
  block: Extract<Block, { type: "insight" }>,
  path: DiagnosticPath,
): void {
  const most = ctx.limits.maxInsightItems;
  for (const key of ["highlights", "concerns"] as const) {
    const count = block.props[key]?.length ?? 0;
    if (count > most)
      report(
        ctx,
        "insight_items_limit_exceeded",
        [...path, "props", key],
        `Insight "${block.id}" has ${count} ${key}; only the first ${most} are drawn`,
        { blockId: block.id },
      );
  }
}

/** What a pass of `limitTree` finds wrong with a block: the block falls back. */
interface OverLimit {
  code: DiagnosticCode;
  message: string;
}

/**
 * One pass of a limit over the blocks still drawn, depth-first. A block `check` returns something
 * for is reported and falls back with what is in it; it is not counted by the passes after.
 */
function limitTree(
  ctx: Ctx,
  root: BlockNode,
  check: (block: Block, path: DiagnosticPath) => OverLimit | undefined,
): BlockNode {
  const visit = (node: BlockNode, path: DiagnosticPath): BlockNode => {
    if (node.status !== "ok") return node;
    const over = check(node.block, path);
    if (over !== undefined) {
      report(ctx, over.code, path, over.message, { blockId: node.block.id });
      return fallbackOf(node, over.code, over.message);
    }
    node.children = node.children.map((child, i) => visit(child, [...path, "children", i]));
    return node;
  };
  return visit(root, ["root"]);
}

/**
 * The limits that add up over the document (m10-rc3.md 2.2). Each counts what the ones before it
 * left: a lowered `max` of a repeat, and no block that fell back.
 */
function limitTotals(ctx: Ctx, root: BlockNode, datasets: Record<string, DatasetEntry>): BlockNode {
  const datasetOf = (block: Block): Dataset | undefined => {
    const name = block.dataset;
    const entry = name !== undefined && Object.hasOwn(datasets, name) ? datasets[name] : undefined;
    return entry?.status === "ok" ? entry.dataset : undefined;
  };
  /** The replicas a repeat draws; all it may draw while its values are not known. */
  const replicasOf = (block: RepeatBlock): number => {
    const dataset = datasetOf(block);
    const expanded = dataset ? expandRepeat(block, dataset) : "pending";
    return expanded === "pending"
      ? (block.props.max ?? DEFAULT_REPEAT_MAX)
      : expanded.replicas.length;
  };
  const passes = [limitSeries, limitAllReplicas, limitCharts, limitTableCells, limitMarkdownCells];
  return passes.reduce((tree, pass) => pass(ctx, tree, replicasOf, datasetOf), root);
}

type ReplicasOf = (block: RepeatBlock) => number;
type DatasetOf = (block: Block) => Dataset | undefined;

/**
 * `maxTotalReplicas`: a repeat draws what the ones before it left, and falls back when that is
 * nothing. Lowering one whose values are not known yet says nothing (like `limitReplicas`): it may
 * have no more than that, and the notice of the values left out tells the reader when it has.
 */
function limitAllReplicas(
  ctx: Ctx,
  root: BlockNode,
  replicasOf: ReplicasOf,
  datasetOf: DatasetOf,
): BlockNode {
  const most = ctx.limits.maxTotalReplicas;
  let left = most;
  return limitTree(ctx, root, (block, path) => {
    if (block.type !== "repeat") return undefined;
    const replicas = replicasOf(block);
    if (replicas <= left) {
      left -= replicas;
      return undefined;
    }
    const total = `the limit of ${most} replicas in the document`;
    if (left === 0)
      return {
        code: "replicas_limit_exceeded",
        message: `Repeat "${block.id}" is over ${total}`,
      };
    block.props.max = left;
    left = 0;
    if (block.props.values === undefined && datasetOf(block)?.type !== "inline") return undefined;
    report(
      ctx,
      "replicas_limit_exceeded",
      [...path, "props", "max"],
      `Repeat "${block.id}" draws only ${block.props.max} replicas because of ${total}`,
      { blockId: block.id },
    );
    return undefined;
  });
}

/** `maxSeriesPerChart`. A repeat of such a chart falls back whole: every replica has the series. */
function limitSeries(ctx: Ctx, root: BlockNode): BlockNode {
  const most = ctx.limits.maxSeriesPerChart;
  return limitTree(ctx, root, (block) => {
    const drawn = drawnBlock(block);
    if (drawn.type !== "chart" || drawn.props.series.length <= most) return undefined;
    return {
      code: "chart_series_limit_exceeded",
      message: `Block "${block.id}" has ${drawn.props.series.length} series; at most ${most} are drawn`,
    };
  });
}

/** `maxCharts`. A repeat of charts counts its replicas and falls back whole when they do not all fit. */
function limitCharts(ctx: Ctx, root: BlockNode, replicasOf: ReplicasOf): BlockNode {
  const most = ctx.limits.maxCharts;
  let drawn = 0;
  return limitTree(ctx, root, (block) => {
    if (drawnBlock(block).type !== "chart") return undefined;
    const charts = block.type === "repeat" ? replicasOf(block) : 1;
    if (charts > 0 && drawn + charts > most)
      return {
        code: "charts_limit_exceeded",
        message: `Block "${block.id}" is over the limit of ${most} charts`,
      };
    drawn += charts;
    return undefined;
  });
}

/**
 * `maxTableCells` (m10-rc3.md 2.1). Every table first takes what it draws on screen, or falls back;
 * the rows it prints past those come from what is left then, and `print.maxRows` is lowered to them.
 * What a filter or a scroll changes is not counted, so the result is the same at every moment.
 */
function limitTableCells(
  ctx: Ctx,
  root: BlockNode,
  replicasOf: ReplicasOf,
  datasetOf: DatasetOf,
): BlockNode {
  const most = ctx.limits.maxTableCells;
  let left = most;
  /** Tables that print more rows than they draw on screen, in document order. */
  const printing: (() => void)[] = [];
  const tree = limitTree(ctx, root, (block, path) => {
    const table = drawnBlock(block);
    const dataset = datasetOf(block);
    if (table.type !== "table" || dataset === undefined) return undefined;
    const tables = block.type === "repeat" ? replicasOf(block) : 1;
    const columns = cellsPerRow(table, dataset);
    if (tables === 0 || columns === 0) return undefined;
    const known = dataset.type === "inline";
    // Of the table itself: a repeat has no transform, its template has.
    const rows = Math.min(
      known ? dataset.rows.length : Infinity,
      table.transform?.limit ?? Infinity,
    );
    // The replicas of a repeat share the rows of an inline dataset, unless a value is written twice.
    const values = block.type === "repeat" ? block.props.values : undefined;
    const shared =
      known && new Set(values).size === (values?.length ?? 0) ? dataset.rows.length : Infinity;
    const allTables = (perTable: number) => columns * Math.min(shared, tables * perTable);
    const onScreen = columns * tables + allTables(Math.min(rows, MAX_PLAIN_TABLE_ROWS));
    if (onScreen > left)
      return {
        code: "table_cells_limit_exceeded",
        message: `Block "${block.id}" is over the limit of ${most} table cells in the document`,
      };
    left -= onScreen;
    const maxRows = table.print?.maxRows ?? DEFAULT_PRINT_MAX_ROWS;
    const printed = Math.min(rows, maxRows);
    if (printed <= MAX_PLAIN_TABLE_ROWS) return undefined;
    printing.push(() => {
      // Past the rows on screen. The difference, so that rows the replicas share count once.
      const onPaper = allTables(printed) - allTables(MAX_PLAIN_TABLE_ROWS);
      if (onPaper <= left) {
        left -= onPaper;
        return;
      }
      // More is printed than is on screen, so the replicas have not used up the shared rows yet.
      const more = Math.floor(left / (columns * tables));
      left -= more * columns * tables;
      const lowered = MAX_PLAIN_TABLE_ROWS + more;
      table.print = { ...table.print, maxRows: lowered };
      // It may have no more rows than that; the notice of the rows left out tells when it has.
      if (!known) return;
      const at = block.type === "repeat" ? [...path, "props", "template"] : path;
      report(
        ctx,
        "table_cells_limit_exceeded",
        [...at, "print", "maxRows"],
        `Table "${table.id}" prints at most ${lowered} rows because of the limit of ${most} table cells in the document`,
        { blockId: block.id },
      );
    });
    return undefined;
  });
  for (const print of printing) print();
  return tree;
}

/**
 * The texts of a block that are drawn as markdown. A repeat has none: its template cannot hold one.
 * Highlights and concerns count although a table in them shows as plain text: the renderer builds
 * its cells before it unwraps them, which takes about as long as drawing the table.
 */
function markdownTexts(block: Block, limits: DistillLimits): string[] {
  if (block.type === "markdown") return [block.props.content];
  if (block.type === "callout") return block.props.format === "markdown" ? [block.props.body] : [];
  if (block.type !== "insight" || block.props.format !== "markdown") return [];
  const { summary, highlights, concerns } = block.props;
  const drawn = [highlights, concerns].flatMap(
    (items) => items?.slice(0, limits.maxInsightItems) ?? [],
  );
  return [summary, ...drawn.map((item) => item.text)];
}

/** `maxMarkdownTableCells` (m10-rc6.md 2.2). A block falls back whole when its texts do not all fit. */
function limitMarkdownCells(ctx: Ctx, root: BlockNode): BlockNode {
  const most = ctx.limits.maxMarkdownTableCells;
  let drawn = 0;
  return limitTree(ctx, root, (block) => {
    const texts = markdownTexts(block, ctx.limits);
    const cells = texts.reduce((sum, text) => sum + markdownCells(text), 0);
    if (drawn + cells > most)
      return {
        code: "markdown_cells_limit_exceeded",
        message: `Block "${block.id}" is over the limit of ${most} table cells in the markdown of the document`,
      };
    drawn += cells;
    ctx.markdownCells = drawn;
    return undefined;
  });
}

/**
 * Warns of each size past the recommended one (m10-rc8.md 4): a warning in strict mode too, because
 * the document is drawn whole. Counts what the limits left.
 */
function reportSize(ctx: Ctx, document: ParsedDocument): void {
  const size = documentSize(document, ctx.limits);
  let dataCells = 0;
  for (const entry of Object.values(document.datasets))
    if (entry.status === "ok" && entry.dataset.type === "inline")
      dataCells += entry.dataset.rows.length * entry.dataset.columns.length;
  const compare = (
    code: DiagnosticCode,
    count: number,
    most: number,
    what: string,
    slow: string,
    path: DiagnosticPath = ["root"],
  ) => {
    if (count > most)
      report(
        ctx,
        code,
        path,
        `The document ${what.replace("#", String(count))}; more than the recommended ${most} may be slow to ${slow}`,
        { severity: "warning" },
      );
  };
  const { charts, chartPoints, tableCells, blocks, dataCells: cells } = RECOMMENDED;
  compare("charts_over_recommended", size.charts, charts, "draws # charts", "draw");
  compare(
    "chart_points_over_recommended",
    size.points,
    chartPoints,
    "draws # points in its charts",
    "draw",
  );
  compare(
    "table_cells_over_recommended",
    size.tableCells + ctx.markdownCells,
    tableCells,
    "draws # table cells (markdown tables included)",
    "draw",
  );
  compare("blocks_over_recommended", ctx.blocks, blocks, "has # blocks", "draw");
  compare("data_cells_over_recommended", dataCells, cells, "holds # data cells", "load", [
    "datasets",
  ]);
}

/**
 * Runs `check` on a repeat's template. Its diagnostics, listed or only counted, name the repeat: the
 * template is not a block of the document.
 */
function attributedTo<T>(ctx: Ctx, blockId: string, check: () => T): T {
  const listed = ctx.diagnostics.length;
  const counted = ctx.unreported.length;
  const result = check();
  for (const d of ctx.diagnostics.slice(listed)) d.blockId = blockId;
  for (const u of ctx.unreported.slice(counted)) u.blockId = blockId;
  return result;
}

/**
 * Validates and repairs `repeat.props.template` as a chart, table or custom block of its own, and
 * puts the result into `data`. Returns the repeat's fallback when the template cannot be used,
 * except for an unregistered custom block without a registry (see `Ctx.heldRepeats`).
 */
function walkTemplate(
  ctx: Ctx,
  raw: Record<string, unknown>,
  data: Record<string, unknown>,
  path: DiagnosticPath,
  depth: number,
): InvalidBlockNode | undefined {
  const at: DiagnosticPath = [...path, "props", "template"];
  const written = getAt(raw, ["props", "template"]) as Record<string, unknown>;
  const id = data.id as string;
  if (typeof written.type === "string" && !TEMPLATE_TYPES.has(written.type)) {
    const message = `Repeat "${id}": a template cannot be a "${written.type}" block`;
    return invalidNode(ctx, raw, path, "repeat_invalid", message, at);
  }
  // `title` and `when` are not used, and the repeat's `dataset` stands for the template's own.
  const copy = shallowCopy(written) as Record<string, unknown>;
  delete copy.title;
  delete copy.when;
  copy.dataset = data.dataset;
  // The template is not a nesting level: it is as deep as its repeat.
  const node = attributedTo(ctx, id, () => walk(ctx, copy, at, depth, true));
  if (node.status === "invalid") {
    const fallback = invalidNode(ctx, raw, path, node.reason, node.message, null);
    if (node.reason !== "unknown_custom_block" || ctx.hasRegistry) return fallback;
    ctx.heldRepeats.set(data, fallback);
    return undefined;
  }
  // Where the block sits, whether it shows and where a page breaks are the repeat's to say. The
  // values are checked above like any block's; what acts on one replica stays: `print.maxRows` (its
  // rows) and `layout.minHeight` (its height in a slide plan).
  const { dataset: _dataset, layout, visibility: _visibility, print, ...rest } = node.block;
  const maxRows = print?.maxRows;
  const minHeight = layout?.minHeight;
  const template = {
    ...rest,
    ...(maxRows === undefined ? {} : { print: { maxRows } }),
    ...(minHeight === undefined ? {} : { layout: { minHeight } }),
  };
  (data.props as Record<string, unknown>).template = template;
  return undefined;
}

/** Why a repeat cannot be drawn from its dataset (m6.md §3.2), if it cannot. */
function repeatProblem(
  props: RepeatBlock["props"],
  dataset: Dataset,
): { message: string; at: "by" | "template" | "values" } | undefined {
  const { by, values, template } = props;
  const type = dataset.columns.find((c) => c.key === by)?.type;
  if (type === undefined) return { at: "by", message: `by refers to unknown column ${by}` };
  if (type === "datetime") return { at: "by", message: "by cannot be a datetime column" };
  if (!holdsAllRows(dataset)) {
    if (values === undefined) return { at: "values", message: "a ref dataset needs values" };
    if (template.type !== "table")
      return { at: "template", message: "a ref dataset allows only a table template" };
    if (type === "boolean")
      return { at: "by", message: "by cannot be a boolean column of a ref dataset" };
  }
  if (values?.some((v) => !isCellValueValid(type, v)))
    return { at: "values", message: `values must fit the ${type} column ${by}` };
  return undefined;
}

function collectNodes(node: BlockNode, out: BlockNode[] = []): BlockNode[] {
  out.push(node);
  if (node.status === "ok") for (const c of node.children) collectNodes(c, out);
  return out;
}

function pathArray(nodePath: string): DiagnosticPath {
  const out: DiagnosticPath = [];
  for (const m of nodePath.matchAll(/([^.[\]]+)|\[(\d+)\]/g))
    out.push(m[2] !== undefined ? Number(m[2]) : (m[1] as string));
  return out;
}

/** The most characters a saved `original` may hold in total (m3.md 3.17); the same limit as `applyBlockEdit`. */
const ORIGINAL_MAX = 20_000;

/**
 * Code points of `text`, counting no further than `limit + 1`. Always code points, never UTF-16
 * units, so that this and `applyBlockEdit` (which counts code points) agree on what is too large.
 */
function codePointCount(text: string, limit: number): number {
  let n = 0;
  for (const _ of text) if (++n > limit) break;
  return n;
}

type ChartBlock = Extract<Block, { type: "chart" }>;
type TableBlock = Extract<Block, { type: "table" }>;
type ConditionalFormat = NonNullable<
  NonNullable<TableBlock["props"]>["conditionalFormats"]
>[number];

/** Options that do not fit the chartType: ignored (dropped) with `chart_option_ignored` (m3.md 3.10). */
function ignoreChartOptions(ctx: Ctx, b: ChartBlock, p: DiagnosticPath): void {
  const props = b.props;
  const base = [...p, "props"];
  const round = props.chartType === "pie" || props.chartType === "donut";
  // The chart types that show one series: the first is kept (m3.md 3.10, m4.md 3.9).
  const single = round || SINGLE_SERIES.has(props.chartType);
  const ignore = (path: DiagnosticPath, what: string) =>
    report(
      ctx,
      "chart_option_ignored",
      [...base, ...path],
      `Chart "${b.id}": ${what} does not apply to a ${props.chartType} chart; ignored`,
      { blockId: b.id },
    );
  if (single && props.series.length > 1) {
    for (let i = 1; i < props.series.length; i++)
      ignore(["series", i], `series ${i + 1} (a ${props.chartType} chart shows one series)`);
    props.series = props.series.slice(0, 1);
  }
  const combo =
    props.chartType === "bar" || props.chartType === "line" || props.chartType === "area";
  props.series.forEach((series, i) => {
    if (series.type !== undefined && !combo) {
      ignore(["series", i, "type"], `"type" of series ${i + 1}`);
      delete series.type;
    }
    if (series.axis !== undefined && round) {
      ignore(["series", i, "axis"], `"axis" of series ${i + 1}`);
      delete series.axis;
    }
  });
  if (round && props.referenceLines !== undefined) {
    ignore(["referenceLines"], "referenceLines");
    delete props.referenceLines;
  }
  if (round && props.annotations !== undefined) {
    ignore(["annotations"], "annotations");
    delete props.annotations;
  }
  if (props.chartType === "pie" && props.centerValue !== undefined) {
    ignore(["centerValue"], "centerValue");
    delete props.centerValue;
  }
  // The v0.4 column props each belong to one chart type.
  for (const key of CHART_COLUMN_PROPS) {
    if (props[key] === undefined || CHART_COLUMN_PROP_TYPES[key] === props.chartType) continue;
    ignore([key], `"${key}"`);
    delete props[key];
  }
}

const SINGLE_SERIES = new Set<string>(["heatmap", "funnel", "waterfall"]);

/** The v0.4 chart props that name a column, and the one chart type each is for (m4.md 3.9). */
const CHART_COLUMN_PROP_TYPES = {
  y: "heatmap",
  size: "scatter",
  pointLabel: "scatter",
  conversion: "funnel",
  cumulative: "waterfall",
  totalFlag: "waterfall",
} as const;
const CHART_COLUMN_PROPS = Object.keys(
  CHART_COLUMN_PROP_TYPES,
) as (keyof typeof CHART_COLUMN_PROP_TYPES)[];

/** The column props that only add a display: a missing column drops the prop, not the chart. */
const DISPLAY_COLUMN_PROPS = ["pointLabel", "conversion", "cumulative", "totalFlag"] as const;

/** The column types each chart type reads (m4.md 3.9). */
const CHART_COLUMN_TYPES: Record<string, { x: ColumnType[]; series: ColumnType[] }> = {
  scatter: { x: ["number"], series: ["number"] },
  heatmap: { x: ["string", "date"], series: ["number"] },
  funnel: { x: ["string"], series: ["number"] },
  waterfall: { x: ["string"], series: ["number"] },
};
const CHART_EXTRA_COLUMN_TYPES: Record<(typeof CHART_COLUMN_PROPS)[number], ColumnType[]> = {
  y: ["string", "date"],
  size: ["number"],
  pointLabel: ["string"],
  conversion: ["number"],
  cumulative: ["number"],
  totalFlag: ["boolean"],
};

/**
 * What a chart of a v0.4 type cannot do with its props and columns, or undefined when it is fine:
 * a heatmap needs `y`, and every column must have the type the chart type reads. The first problem
 * found, with the part of `props` it is about.
 */
function chartColumnProblem(
  props: ChartBlock["props"],
  typeOf: (key: string) => ColumnType | undefined,
): { message: string; path: DiagnosticPath } | undefined {
  const types = CHART_COLUMN_TYPES[props.chartType];
  if (types === undefined) return undefined;
  if (props.chartType === "heatmap" && props.y === undefined)
    return { message: 'a heatmap needs "y", the column of its rows', path: [] };
  const mismatch = (what: string, path: DiagnosticPath, key: string, allowed: ColumnType[]) => {
    const type = typeOf(key);
    return type === undefined || allowed.includes(type)
      ? undefined
      : {
          message: `${what} "${key}" is a ${type} column; a ${props.chartType} chart reads ${allowed.join(" or ")}`,
          path,
        };
  };
  const found = [
    mismatch('"x"', ["x"], props.x, types.x),
    ...props.series.map((s, i) =>
      mismatch(`series ${i + 1}`, ["series", i, "field"], s.field, types.series),
    ),
    ...CHART_COLUMN_PROPS.map((key) => {
      const column = props[key];
      return column === undefined
        ? undefined
        : mismatch(`"${key}"`, [key], column, CHART_EXTRA_COLUMN_TYPES[key]);
    }),
  ];
  return found.find((f) => f !== undefined);
}

/** Why a conditional format cannot apply to a column of `type`, or undefined when it can (m3.md 3.11). */
function conditionalFormatProblem(rule: ConditionalFormat, type: ColumnType): string | undefined {
  const problem = opValueProblem(rule.when.op, type, rule.when.value);
  if (problem !== undefined) return problem;
  if ((rule.style ?? "tone") === "tone")
    return rule.tone === undefined ? 'style "tone" needs a tone' : undefined;
  if (rule.target === "row") return 'style "bar" is for a cell only (target "row")';
  if (rule.max === undefined) return 'style "bar" needs a max';
  const min = rule.min ?? 0;
  return min < rule.max
    ? undefined
    : `style "bar" needs min < max (got min ${min}, max ${rule.max})`;
}

/**
 * Conditional formats, `rowDetail` and `groupBy` against the table's columns (m3.md 3.11): each
 * rule or column that cannot apply is dropped on its own (a rule is dropped whole). A subtotal's
 * `values` are checked like `totalRow.values`: an unknown column is dropped, the subtotal stays.
 * A rule is reported at its index in the written JSON (`ctx.ruleIndex`), not in the repaired array.
 */
function checkTableOptions(
  ctx: Ctx,
  b: TableBlock,
  p: DiagnosticPath,
  columns: readonly { key: string; type: ColumnType }[],
): void {
  const props = b.props;
  if (!props) return;
  const base = [...p, "props"];
  const typeOf = new Map(columns.map((c) => [c.key, c.type] as const));
  const missing = (path: DiagnosticPath, key: string, what: string) =>
    report(
      ctx,
      "column_not_found",
      [...base, ...path],
      `Table "${b.id}": ${what} refers to unknown column "${key}"; dropped`,
      { blockId: b.id, forward: true },
    );

  if (props.conditionalFormats !== undefined) {
    const kept: ConditionalFormat[] = [];
    props.conditionalFormats.forEach((rule, i) => {
      const at = ["conditionalFormats", ctx.ruleIndex.get(rule) ?? i];
      const type = typeOf.get(rule.column);
      if (type === undefined)
        return missing([...at, "column"], rule.column, "a conditional format");
      const problem = conditionalFormatProblem(rule, type);
      if (problem !== undefined)
        return report(
          ctx,
          "conditional_format_invalid",
          [...base, ...at],
          `Table "${b.id}": conditional format dropped: ${problem}`,
          { blockId: b.id },
        );
      kept.push(rule);
    });
    if (kept.length === 0) delete props.conditionalFormats;
    else if (kept.length < props.conditionalFormats.length) props.conditionalFormats = kept;
  }

  if (props.rowDetail !== undefined) {
    const kept: string[] = [];
    props.rowDetail.columns.forEach((key, i) => {
      if (typeOf.has(key)) kept.push(key);
      else missing(["rowDetail", "columns", i], key, "the row detail");
    });
    if (kept.length === 0) delete props.rowDetail;
    else if (kept.length < props.rowDetail.columns.length) props.rowDetail.columns = kept;
  }

  if (props.groupBy !== undefined && !typeOf.has(props.groupBy.field)) {
    missing(["groupBy", "field"], props.groupBy.field, "the grouping");
    delete props.groupBy;
  }

  props.groupBy?.subtotals?.forEach((subtotal, i) => {
    for (const key of Object.keys(subtotal.values)) {
      if (typeOf.has(key)) continue;
      missing(["groupBy", "subtotals", i, "values", key], key, "a subtotal");
      delete subtotal.values[key];
    }
  });
}

/** The fewest and the most columns a sparkline reads (m4.md 3.10). */
const SPARKLINE_COLUMNS = { min: 2, max: 60 };

type Sparkline = NonNullable<NonNullable<TableBlock["props"]>["sparklines"]>[number];

/** What a sparkline is checked against when the dataset lists its columns. */
interface SparklineColumns {
  /** Every key of the dataset. */
  known: ReadonlySet<string>;
  /** The columns the table can read (a transform's `pick` leaves the others out). */
  shown: ReadonlySet<string>;
  typeOf: ReadonlyMap<string, ColumnType>;
}

/** Why a `when` condition cannot be used, or undefined when it can (m5.md §3.2). */
function whenProblem(condition: WhenCondition, filters: readonly Filter[]): string | undefined {
  const { op, value } = condition;
  const filter = filters.find((f) => f.id === condition.filter);
  if (!filter) return `there is no filter "${condition.filter}"`;
  if (op === "set" || op === "unset")
    return value === undefined ? undefined : `op "${op}" takes no value`;
  if (filter.type === "date_range" || filter.type === "search")
    return `a ${filter.type} filter takes only "set" or "unset"`;
  if (op === "eq") return typeof value === "string" ? undefined : `op "eq" takes a string`;
  return Array.isArray(value) && value.length >= 1 && value.length <= 50
    ? undefined
    : `op "in" takes 1 to 50 strings`;
}

/** Drops the whole `when` of a block when one of its conditions cannot be used. */
function checkWhen(
  ctx: Ctx,
  b: { id: string; when?: WhenCondition[] },
  p: DiagnosticPath,
  filters: readonly Filter[],
): void {
  for (const [i, condition] of (b.when ?? []).entries()) {
    const problem = whenProblem(condition, filters);
    if (problem === undefined) continue;
    report(ctx, "when_invalid", [...p, "when", i], `Block "${b.id}": ${problem}; when ignored`, {
      blockId: b.id,
    });
    delete b.when;
    return;
  }
}

/** Why a chart's `crossFilter` cannot work, or undefined when it can (m5.md §3.1). */
function crossFilterProblem(
  crossFilter: { filter: string; field?: string },
  filters: readonly Filter[],
  column: string,
  columns: readonly Column[] | undefined,
): string | undefined {
  const filter = filters.find((f) => f.id === crossFilter.filter);
  if (!filter) return `there is no filter "${crossFilter.filter}"`;
  if (filter.type !== "select" && filter.type !== "multi_select")
    return `filter "${filter.id}" is a ${filter.type} filter, not select or multi_select`;
  if (filter.bindings.length === 0) return `filter "${filter.id}" is bound to no dataset`;
  if (columns && !columns.some((c) => c.key === column)) return `unknown column ${column}`;
  return undefined;
}

/**
 * Sparklines (m4.md 3.10): one that cannot be drawn is dropped on its own, with `sparkline_invalid`,
 * reported at its index in the written JSON. Returns the keys of the ones that stay.
 */
function checkSparklines(
  ctx: Ctx,
  b: TableBlock,
  p: DiagnosticPath,
  cols: SparklineColumns,
): Set<string> {
  const kept = new Set<string>();
  const props = b.props;
  const sparklines = props?.sparklines;
  if (!props || sparklines === undefined) return kept;
  const survivors = sparklines.filter((sparkline, i) => {
    const problem = sparklineProblem(sparkline, cols, kept);
    if (problem === undefined) {
      kept.add(sparkline.key);
      return true;
    }
    report(
      ctx,
      "sparkline_invalid",
      [...p, "props", "sparklines", ctx.ruleIndex.get(sparkline) ?? i],
      `Table "${b.id}": sparkline ${sparkline.key} dropped: ${problem}`,
      { blockId: b.id },
    );
    return false;
  });
  if (survivors.length === 0) delete props.sparklines;
  else if (survivors.length < sparklines.length) props.sparklines = survivors;
  return kept;
}

/** Why a sparkline cannot be drawn, or undefined when it can. */
function sparklineProblem(
  sparkline: Sparkline,
  cols: SparklineColumns,
  taken: ReadonlySet<string>,
): string | undefined {
  if (cols.known.has(sparkline.key)) return "its key is a column of the dataset";
  if (taken.has(sparkline.key)) return "its key is used by another sparkline";
  const count = sparkline.columns.length;
  if (count < SPARKLINE_COLUMNS.min || count > SPARKLINE_COLUMNS.max)
    return `it reads ${count} column(s), not ${SPARKLINE_COLUMNS.min} to ${SPARKLINE_COLUMNS.max}`;
  const { shown, typeOf } = cols;
  for (const key of sparkline.columns) {
    const type = typeOf.get(key);
    if (type === undefined) return `unknown column ${key}`;
    if (!shown.has(key)) return `column ${key} is left out by the transform's pick`;
    if (type !== "number") return `column ${key} is a ${type} column, not number`;
  }
  return undefined;
}

/** The fallback of a block whose problem is already reported. */
function fallbackOf(n: OkBlockNode, reason: DiagnosticCode, message: string): InvalidBlockNode {
  const out: InvalidBlockNode = {
    status: "invalid",
    path: n.path,
    id: n.block.id,
    type: n.block.type,
    reason,
    message,
  };
  if (n.block.title !== undefined) out.title = n.block.title;
  const numbered = (n.block as { props?: { numbered?: unknown } }).props?.numbered;
  if (typeof numbered === "boolean") out.numbered = numbered;
  return out;
}

/** Semantic checks over the validated tree. Returns the (possibly replaced) node. */
function checkTree(
  ctx: Ctx,
  root: BlockNode,
  datasets: Record<string, DatasetEntry>,
  filters: readonly Filter[],
  meta: Meta,
): BlockNode {
  const counts = new Map<string, number>();
  for (const n of collectNodes(root)) {
    const id = n.status === "ok" ? n.block.id : n.id;
    if (id !== undefined) counts.set(id, (counts.get(id) ?? 0) + 1);
  }

  const toInvalid = (
    n: OkBlockNode,
    reason: DiagnosticCode,
    message: string,
    diag: DiagnosticPath,
    forward?: boolean,
  ): InvalidBlockNode => {
    report(
      ctx,
      reason,
      diag,
      message,
      forward === undefined ? { blockId: n.block.id } : { blockId: n.block.id, forward },
    );
    return fallbackOf(n, reason, message);
  };

  // `isTemplate`: `n` is the template of a repeat. Its id is not an id of the document.
  const visit = (n: BlockNode, isTemplate = false): BlockNode => {
    if (n.status === "invalid") return n;
    const held = ctx.heldRepeats.get(n.block);
    const checked = check(n, isTemplate);
    return held ?? checked;
  };

  const check = (n: OkBlockNode, isTemplate: boolean): BlockNode => {
    const b = n.block;
    const p = pathArray(n.path);
    // A container is never replaced for a semantic problem of its own: that would hide all of its
    // valid children (and, for the root, the whole document). Containers report and keep going.
    const isContainer = CONTAINERS.has(b.type);
    const fail = (
      reason: DiagnosticCode,
      message: string,
      diag: DiagnosticPath,
      forward?: boolean,
    ): InvalidBlockNode | undefined => {
      if (!isContainer) return toInvalid(n, reason, message, diag, forward);
      report(
        ctx,
        reason,
        diag,
        message,
        forward === undefined ? { blockId: b.id } : { blockId: b.id, forward },
      );
      return undefined;
    };

    checkWhen(ctx, b, p, filters);

    if (!isTemplate && (counts.get(b.id) ?? 0) > 1) {
      // ADR 0002 A-8: both blocks fall back (renderer state is keyed by id). Only the root is kept.
      if (n !== root)
        return toInvalid(n, "duplicate_id", `Block id "${b.id}" is used more than once`, [
          ...p,
          "id",
        ]);
      report(ctx, "duplicate_id", [...p, "id"], `Block id "${b.id}" is used more than once`, {
        blockId: b.id,
      });
    }

    let entry: DatasetEntry | undefined;
    if (b.dataset !== undefined) {
      entry = Object.hasOwn(datasets, b.dataset) ? datasets[b.dataset] : undefined;
      const r = !entry
        ? fail("dataset_missing", `Dataset "${b.dataset}" is not defined`, [...p, "dataset"])
        : entry.status === "invalid"
          ? fail(
              "dataset_unusable",
              `Dataset "${b.dataset}" cannot be used: ${entry.message}`,
              [...p, "dataset"],
              FORWARD_CODES.has(entry.reason) || ctx.invalidUrlDatasets.has(entry),
            )
          : undefined;
      if (r) return r;
      if (isContainer && entry?.status !== "ok") {
        delete b.dataset;
        entry = undefined;
      }
    }

    // Children first, so that checks on a container see which candidates actually fell back.
    n.children = n.children.map((child) => visit(child));
    const ds = entry?.status === "ok" ? entry.dataset : undefined;
    const columns = ds?.columns;
    const columnType = (key: string) => columns?.find((c) => c.key === key)?.type;

    // transform (m3.md 3.14): only on a block that reads an inline dataset. Without a dataset it is
    // ignored without a word; on a ref or url dataset it is dropped. A part that cannot apply is
    // dropped on its own. A repeat has no rows of its own: its template's transform is the one used.
    if (b.transform !== undefined && ds !== undefined) {
      if (b.type === "repeat") {
        report(
          ctx,
          "transform_invalid",
          [...p, "transform"],
          `Block "${b.id}": a repeat does not use transform; write it in the template. The transform is ignored`,
          { blockId: b.id },
        );
        delete b.transform;
      } else if (ds.type !== "inline") {
        report(
          ctx,
          "transform_invalid",
          [...p, "transform"],
          `Block "${b.id}": transform needs an inline dataset; "${b.dataset}" is a ${ds.type} dataset. The transform is ignored`,
          { blockId: b.id },
        );
        delete b.transform;
      } else {
        const checked = checkTransform(ds.columns, b.transform);
        const entriesOf = (key: unknown) =>
          key === "filter" || key === "sort" ? b.transform?.[key] : undefined;
        for (const problem of checked.problems) {
          // An entry is reported at its index in the written JSON, not in the repaired array.
          const [key, index, ...rest] = problem.path;
          const written = typeof index === "number" ? entriesOf(key)?.[index] : undefined;
          // The rows are shown without a condition whose column a limit removed.
          if (
            key === "filter" &&
            problem.code === "column_not_found" &&
            ctx.cutColumns.get(b.dataset ?? "")?.has(b.transform.filter![index as number]!.field)
          )
            ctx.truncated.filters++;
          const at =
            written === undefined || typeof written !== "object"
              ? problem.path
              : [key as string, ctx.ruleIndex.get(written) ?? (index as number), ...rest];
          report(
            ctx,
            problem.code,
            [...p, "transform", ...at],
            `Block "${b.id}": transform ${problem.message}; dropped`,
            {
              blockId: b.id,
              ...(problem.code === "column_not_found" ? { forward: true } : {}),
            },
          );
        }
        if (checked.problems.length > 0) {
          if (checked.transform === undefined) delete b.transform;
          else b.transform = checked.transform;
        }
      }
    }

    switch (b.type) {
      case "insight":
      case "callout": {
        if (b.type === "insight" && b.props.refs !== undefined) {
          // A ref to a block that is not in the document is dropped. A block that fell back still
          // has its id (the link goes to the fallback display).
          const refs = b.props.refs;
          const kept = refs.filter((ref, i) => {
            if (counts.has(ref.blockId)) return true;
            report(
              ctx,
              "insight_ref_not_found",
              [...p, "props", "refs", i, "blockId"],
              `Insight "${b.id}" refers to block "${ref.blockId}", which is not in the document; the ref is dropped`,
              { blockId: b.id },
            );
            return false;
          });
          if (kept.length === 0) delete b.props.refs;
          else if (kept.length < refs.length) b.props.refs = kept;
        }
        const original = b.props.original;
        if (original !== undefined) {
          const texts =
            "summary" in original
              ? [
                  original.summary,
                  ...(original.highlights ?? []).map((h) => h.text),
                  ...(original.concerns ?? []).map((c) => c.text),
                ]
              : [original.body];
          let size = 0;
          for (const t of texts) {
            size += codePointCount(t, ORIGINAL_MAX - size);
            if (size > ORIGINAL_MAX) break;
          }
          if (size > ORIGINAL_MAX) {
            report(
              ctx,
              "field_dropped",
              [...p, "props", "original"],
              `Block "${b.id}": original is over ${ORIGINAL_MAX} characters in total; dropped`,
              { blockId: b.id },
            );
            delete b.props.original;
          }
        }
        break;
      }
      case "chart": {
        if (ds && !holdsAllRows(ds)) {
          return toInvalid(
            n,
            "chart_ref_dataset",
            `Chart "${b.id}" needs a dataset that holds all its rows (inline, url, or ref with paging "none"); "${b.dataset}" is a paged ref dataset`,
            [...p, "dataset"],
          );
        }
        // Before the column check, so that a series that is ignored does not need a column.
        ignoreChartOptions(ctx, b, p);
        if (columns) {
          const keys = new Set(columns.map((c) => c.key));
          const missing = [
            b.props.x,
            ...b.props.series.map((s) => s.field),
            ...(b.props.y === undefined ? [] : [b.props.y]),
            ...(b.props.size === undefined ? [] : [b.props.size]),
          ].filter((f) => !keys.has(f));
          if (missing.length > 0) {
            return toInvalid(
              n,
              "column_not_found",
              `Chart "${b.id}" refers to unknown column(s): ${missing.join(", ")}`,
              [...p, "props"],
            );
          }
          // A column that only adds a display (a name, a rate, a running total) costs only itself.
          for (const key of DISPLAY_COLUMN_PROPS) {
            const column = b.props[key];
            if (column === undefined || keys.has(column)) continue;
            report(
              ctx,
              "column_not_found",
              [...p, "props", key],
              `Chart "${b.id}": ${key} refers to unknown column ${column}; dropped`,
              { blockId: b.id, forward: true },
            );
            delete b.props[key];
          }
        }
        // The chart types of v0.4 read columns of one type each (m4.md 3.9); without a dataset
        // there is no type to check, but a heatmap still needs its `y`.
        const chartProblem = chartColumnProblem(b.props, columnType);
        if (chartProblem !== undefined) {
          return toInvalid(n, "chart_props_invalid", `Chart "${b.id}": ${chartProblem.message}`, [
            ...p,
            "props",
            ...chartProblem.path,
          ]);
        }
        const { crossFilter } = b.props;
        if (crossFilter) {
          const problem = crossFilterProblem(
            crossFilter,
            filters,
            crossFilter.field ?? b.props.x,
            columns,
          );
          if (problem !== undefined) {
            report(
              ctx,
              "cross_filter_invalid",
              [...p, "props", "crossFilter"],
              `Chart "${b.id}": ${problem}; crossFilter ignored`,
              { blockId: b.id },
            );
            delete b.props.crossFilter;
          }
        }
        // A chart reads only the columns of a non-empty `pick` (m3.md 3.14), so a `pick` without its
        // `x`, a series field, the `crossFilter` field or the `percentField` of a pie / donut (when it is a dataset column;
        // no other chart reads it) would leave it without data. The `pick` alone is
        // dropped (the filters, `sort` and `limit` stay): a chart ignores the columns it does not
        // use, so dropping it costs nothing, where falling back (as for an unknown column) would
        // cost the chart.
        if (b.transform?.pick && b.transform.pick.length > 0) {
          const picked = new Set(b.transform.pick);
          const round = b.props.chartType === "pie" || b.props.chartType === "donut";
          const { percentField } = b.props;
          const needed = [
            b.props.x,
            ...b.props.series.map((s) => s.field),
            ...(b.props.crossFilter?.field === undefined ? [] : [b.props.crossFilter.field]),
            ...CHART_COLUMN_PROPS.flatMap((key) => {
              const column = b.props[key];
              return column !== undefined && columnType(column) !== undefined ? [column] : [];
            }),
            ...(round && percentField !== undefined && columnType(percentField) !== undefined
              ? [percentField]
              : []),
          ];
          const left = [...new Set(needed.filter((f) => !picked.has(f)))];
          if (left.length > 0) {
            report(
              ctx,
              "transform_invalid",
              [...p, "transform", "pick"],
              `Block "${b.id}": transform pick leaves out column(s) the chart needs (${left.join(", ")}); dropped`,
              { blockId: b.id },
            );
            const { pick: _pick, ...rest } = b.transform;
            if (Object.keys(rest).length > 0) b.transform = rest;
            else delete b.transform;
          }
        }
        b.props.series.forEach((s, i) => {
          if (s.format) {
            const f = checkFormat(
              ctx,
              s.format,
              [...p, "props", "series", i, "format"],
              { currency: meta.currency, columnType: columnType(s.field) },
              b.id,
            );
            if (f) s.format = f;
            else delete s.format;
          }
        });
        break;
      }
      case "table": {
        if (columns && b.props) {
          const keys = columns.map((c) => c.key);
          const known = new Set(keys);
          // The columns the table can show: a transform's `pick` when it is not empty (m3.md 3.14;
          // an empty `pick` is no pick, as in `applyTransform`), else every dataset column. The
          // transform was checked above, so `pick` only names columns of the dataset.
          const base = b.transform?.pick && b.transform.pick.length > 0 ? b.transform.pick : keys;
          const shown = new Set(base);
          // A sparkline is a column of the display only (m4.md 3.10): `props.columns` may name it,
          // a sort may not.
          const sparkKeys = checkSparklines(ctx, b, p, {
            known,
            shown,
            typeOf: new Map(columns.map((c) => [c.key, c.type] as const)),
          });
          // `props.columns` picks from that set and the sparklines; with none left, the set without
          // the sparklines' source columns is displayed (`displayedColumns` in the react package).
          const sources = new Set(b.props.sparklines?.flatMap((s) => s.columns));
          let displayed = base.filter((c) => !sources.has(c));
          if (b.props.columns !== undefined) {
            const seen = new Set<string>();
            const kept: string[] = [];
            const removed: string[] = [];
            for (const c of b.props.columns) {
              if (!(shown.has(c) || sparkKeys.has(c)) || seen.has(c)) removed.push(c);
              else {
                seen.add(c);
                kept.push(c);
              }
            }
            if (removed.length > 0) {
              report(
                ctx,
                "table_reference_removed",
                [...p, "props", "columns"],
                `Unknown, repeated or not picked column(s) removed: ${removed.join(", ")}`,
                { blockId: b.id },
              );
            }
            b.props.columns = kept;
            if (kept.length > 0) displayed = kept.filter((c) => !sparkKeys.has(c));
          }
          if (b.props.defaultSort !== undefined) {
            const s = sanitizeTableSort(displayed, b.props.defaultSort);
            if (s.removed.length > 0) {
              report(
                ctx,
                "table_reference_removed",
                [...p, "props", "defaultSort"],
                `Sort field(s) removed (unknown, repeated or not displayed): ${s.removed.join(", ")}`,
                { blockId: b.id },
              );
            }
            b.props.defaultSort = s.sort;
          }
          const totals = b.props.totalRow?.values ?? {};
          for (const key of Object.keys(totals)) {
            if (known.has(key)) continue;
            report(
              ctx,
              "column_not_found",
              [...p, "props", "totalRow", "values", key],
              `Table "${b.id}" has a total for unknown column "${key}"; ignored`,
              { blockId: b.id, forward: true },
            );
            delete totals[key];
          }
          checkTableOptions(ctx, b, p, columns);
        }
        break;
      }
      case "kpi_grid": {
        b.props.items.forEach((item, i) => {
          const ip = [...p, "props", "items", i];
          if (item.format) {
            const f = checkFormat(
              ctx,
              item.format,
              [...ip, "format"],
              { currency: meta.currency },
              b.id,
            );
            if (f) item.format = f;
            else delete item.format;
          }
          item.comparisons?.forEach((c, j) => {
            if (!c.format) return;
            const f = checkFormat(
              ctx,
              c.format,
              [...ip, "comparisons", j, "format"],
              { currency: meta.currency },
              b.id,
            );
            if (f) c.format = f;
            else delete c.format;
          });
        });
        break;
      }
      case "repeat": {
        const problem = ds && repeatProblem(b.props, ds);
        if (problem) {
          return toInvalid(n, "repeat_invalid", `Repeat "${b.id}": ${problem.message}`, [
            ...p,
            "props",
            problem.at,
          ]);
        }
        if (ds) limitReplicas(ctx, b, ds, p);
        // An unchecked custom template gets no checks of its own, like a standalone one.
        if (ctx.heldRepeats.has(b)) break;
        const template = attributedTo(ctx, b.id, () =>
          visit(
            {
              status: "ok",
              path: `${n.path}.props.template`,
              block: { ...b.props.template, dataset: b.dataset } as Block,
              children: [],
            },
            true,
          ),
        );
        if (template.status === "invalid") return fallbackOf(n, template.reason, template.message);
        const { dataset: _dataset, ...checked } = template.block;
        b.props.template = checked as RepeatTemplate;
        break;
      }
      case "switch": {
        const dv = b.props.defaultValue;
        if (dv !== undefined) {
          // Without a registry (the CLI) an unknown custom block counts: the app that renders the
          // document registers it. With one, "unknown" means the app did not, so it falls back.
          const usable = n.children.map((c) => {
            if (c.status === "ok") return c.block.id;
            return !ctx.hasRegistry && c.reason === "unknown_custom_block" ? c.id : undefined;
          });
          if (!usable.includes(dv)) {
            report(
              ctx,
              "switch_default_not_found",
              [...p, "props", "defaultValue"],
              `defaultValue "${dv}" is not a usable candidate id; the first usable candidate is used`,
              { blockId: b.id },
            );
          }
        }
        break;
      }
    }
    return n;
  };
  return visit(root);
}

// ---------------------------------------------------------------------------
// Entry points
// ---------------------------------------------------------------------------

/**
 * Validates a document without throwing (ADR 0002 A).
 * Only three problems fail the whole document; everything else is isolated to the smallest unit.
 */
export function safeParseDocument(input: unknown, options: ParseOptions = {}): ParseResult {
  return parse(input, options, false);
}

/**
 * The document as `getInitialQueries` reads it (not public): a server has no block registry, so an
 * unregistered custom block is kept instead of falling back.
 */
export function parseForQueries(input: unknown, limits?: Partial<DistillLimits>): ParseResult {
  return parse(input, { limits }, true);
}

function parse(input: unknown, options: ParseOptions, keepUnregistered: boolean): ParseResult {
  const ctx: Ctx = {
    keepUnregistered,
    heldRepeats: new WeakMap(),
    strict: options.strict ?? false,
    limits: resolveLimits(options.limits),
    diagnostics: [],
    registry: new Map((options.blocks ?? []).map((b) => [b.name, b])),
    hasRegistry: options.blocks !== undefined,
    ruleIndex: new WeakMap(),
    invalidUrlDatasets: new WeakSet(),
    blocks: 0,
    markdownCells: 0,
    ancestors: new Set(),
    truncated: { blocks: 0, filters: 0, datasets: new Map() },
    unreported: [],
    units: new Map(),
    cutColumns: new Map(),
  };

  if (!isPlainObject(input)) {
    report(ctx, "document_not_object", [], "The document must be a JSON object");
    return { success: false, diagnostics: ctx.diagnostics };
  }
  if (input.version !== "1") {
    // An object is not serialised: it may contain itself or be of any size.
    const { version } = input;
    const written =
      typeof version === "object" && version !== null ? "(an object)" : JSON.stringify(version);
    report(
      ctx,
      "unsupported_version",
      ["version"],
      clip(`Unsupported schema version ${written}; expected "1"`),
    );
    return { success: false, diagnostics: ctx.diagnostics };
  }
  if (!isPlainObject(input.root)) {
    report(ctx, "root_invalid", ["root"], "The document needs a root block object");
    return { success: false, diagnostics: ctx.diagnostics };
  }

  // Envelope: unknown top-level keys are checked directly, since refinements do not run once a
  // field has a type error. Then $schema and minRenderer.
  const unknownTop = Object.keys(input).filter((k) => !ENVELOPE_KEYS.has(k) && !isExtensionKey(k));
  if (unknownTop.length > 0)
    report(ctx, "unknown_key", [], `Unknown key(s) ignored: ${unknownTop.join(", ")}`);
  const envelope: Record<string, unknown> = { ...input };
  for (const k of unknownTop) delete envelope[k];
  for (const key of ["$schema", "minRenderer"]) {
    if (envelope[key] === undefined) continue;
    const { value } = bounded(ctx, envelope[key], [key]);
    if (value === undefined) delete envelope[key];
    else envelope[key] = value;
  }
  const env = safely(envelopeSchema, envelope);
  if (!env.success) {
    for (const i of env.error.issues) {
      if (i.code === "unrecognized_keys") continue;
      const key = i.path[0];
      if (typeof key === "string") {
        report(ctx, "field_dropped", [key], `${key} dropped: ${i.message}`);
        delete envelope[key];
      }
    }
  }

  const limitedMeta = bounded(ctx, input.meta, ["meta"], META_RULES);
  // The title is required: an over-long one becomes empty, not a second problem.
  const titleCut = limitedMeta.found && childOf(limitedMeta.found, "title")?.cut;
  const meta = checkMetaSemantics(
    ctx,
    parseMeta(
      ctx,
      titleCut ? { ...(limitedMeta.value as object), title: "" } : limitedMeta.value,
      limitedMeta.found,
    ),
  );

  // Keys are defined as own properties so that "__proto__" is kept; lookups use Object.hasOwn.
  const datasets: Record<string, DatasetEntry> = {};
  if (input.datasets !== undefined) {
    if (!isPlainObject(input.datasets)) {
      report(ctx, "field_dropped", ["datasets"], "datasets must be an object; ignored");
    } else {
      for (const [key, raw] of Object.entries(input.datasets)) {
        Object.defineProperty(datasets, key, {
          value: parseDataset(ctx, key, raw, meta),
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
    }
  }

  const written = parseFilters(ctx, input.filters, datasets);
  const reportOptions = parseReport(ctx, input.report);
  const theme = parseTheme(ctx, input.theme);
  const tree = walk(ctx, input.root, ["root"]);
  // A repeat adds the filter `repeat:{id}` to its queries: a document filter of that id is removed.
  const taken = new Set(
    collectNodes(tree).flatMap((n) => {
      const type = n.status === "ok" ? n.block.type : n.type;
      return type === "repeat" ? [`repeat:${n.status === "ok" ? n.block.id : n.id}`] : [];
    }),
  );
  const filters = written.filter((f) => !taken.has(f.id));
  const root = limitTotals(ctx, checkTree(ctx, tree, datasets, filters, meta), datasets);
  if (ctx.truncated.blocks > 0) {
    const count = ctx.truncated.blocks;
    const dropped = count >= MAX_COUNTED ? "100,000+" : String(count);
    report(
      ctx,
      "blocks_limit_exceeded",
      ["root"],
      `${dropped} blocks after the first ${ctx.limits.maxBlocks} were left out`,
    );
  }

  const document: ParsedDocument = { version: "1", meta, datasets, filters, root };
  if (reportOptions !== undefined) document.report = reportOptions;
  if (theme !== undefined) document.theme = theme;
  if (typeof envelope.$schema === "string") document.$schema = envelope.$schema;
  if (typeof envelope.minRenderer === "string") document.minRenderer = envelope.minRenderer;
  // The queries of a document do not depend on its size.
  if (!keepUnregistered) reportSize(ctx, document);
  for (const d of checkClaims(document)) {
    const fatal = ctx.strict && d.code !== "claim_unverifiable";
    const path = writtenPath(ctx.units, d.path);
    ctx.diagnostics.push({ ...d, path, ...(fatal ? { severity: "error" } : {}) });
  }

  let rendererSatisfied: boolean | undefined;
  if (options.rendererVersion !== undefined && isSemver(options.rendererVersion)) {
    rendererSatisfied = true;
    if (
      document.minRenderer !== undefined &&
      compareSemver(options.rendererVersion, document.minRenderer) < 0
    ) {
      rendererSatisfied = false;
      report(
        ctx,
        "renderer_too_old",
        ["minRenderer"],
        `This document needs Distill ${document.minRenderer} or later (running ${options.rendererVersion})`,
      );
    }
  }

  const { blocks, filters: lost, datasets: cut } = ctx.truncated;
  if (blocks > 0 || lost > 0 || cut.size > 0)
    document.truncated = {
      blocks,
      filters: lost,
      datasets: [...cut].map(([id, what]) => ({ id, ...what })),
    };

  return { success: true, document, diagnostics: capDiagnostics(ctx), rendererSatisfied };
}

/** Like `safeParseDocument`, but throws `DistillParseError` when the document cannot be read at all. */
export function parseDocument(input: unknown, options: ParseOptions = {}): ParsedDocument {
  const r = safeParseDocument(input, options);
  if (!r.success) throw new DistillParseError(r.diagnostics);
  return r.document;
}
