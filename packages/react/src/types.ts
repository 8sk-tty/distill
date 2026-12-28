/**
 * Public types of `@8sk-tty/distill` (design ch.13, ADR 0002 "Renderer 側の公開型").
 * Within schema v1 they only grow: new optional fields, and new values of
 * `ResolverQuery.purpose`, `ResolvedCondition.op` and the filter `type` (ADR 0002 B, amended
 * 2026-12-10). Code that switches on one of those needs a default branch that rejects values it
 * does not know.
 */
import type {
  ApplyBlockEditResult,
  BlockEdit,
  Cell,
  Column,
  Diagnostic,
  DistillDocument,
  DocumentTheme,
  FilterState,
  FilterValue,
  Format,
  InitialQuery,
  PalettePreset,
  ResolvedCondition,
  ResolvedFilter,
  ReviewStatus,
  Row,
  SchemaBlockDefinition,
  SortSpec,
  DistillLimits,
} from "@8sk-tty/distill-schema";
import type { ComponentType, ReactNode } from "react";
import type { z } from "zod";
import type { ChartAdapter } from "./blocks/chart/adapter.ts";
import type { Messages } from "./i18n/messages-type.ts";

export type {
  ApplyBlockEditResult,
  BlockEdit,
  Cell,
  Column,
  Diagnostic,
  DistillDocument,
  DocumentTheme,
  FilterState,
  FilterValue,
  Format,
  InitialQuery,
  Messages,
  PalettePreset,
  ResolvedCondition,
  ResolvedFilter,
  ReviewStatus,
  Row,
  SortSpec,
};

// ---------------------------------------------------------------------------
// Modes, targets, tiers
// ---------------------------------------------------------------------------

/** "slides": 16:9 slides (m4.md). */
export type Mode = "dashboard" | "report" | "slides";
/** "print" renders the same tree as the print pipeline (used for automated PDF). */
export type Target = "screen" | "print";
/** Width class of the renderer's own box (container query), or "print" for the print tree. */
export type Tier = "narrow" | "medium" | "wide" | "print";
export type Theme = "default" | "shadcn";

// ---------------------------------------------------------------------------
// State (switch selection, sort order, filters). Shared by the screen tree and the print tree.
// ---------------------------------------------------------------------------

export interface DistillState {
  /** Current slide (0-based) of `mode: "slides"`; absent means 0. Other modes ignore it. */
  slide?: number;
  /** switch block id → selected candidate id */
  switch: Record<string, string>;
  /** table block id → sort order (sanitized with `sanitizeTableSort` before use) */
  sort: Record<string, SortSpec[]>;
  /**
   * Filter values (v0.2); absent when the document has no filters. In the controlled `state`,
   * a present object is authoritative (a missing id has no value, `defaultValue` is not used);
   * without it the renderer keeps the filters itself and reports them in `onStateChange`.
   */
  filters?: FilterState;
  /**
   * Chart block id → series names the viewer hid through the legend (v0.3). Unknown block ids and
   * shapes that do not fit are dropped with `series_state_invalid`; so are names that are not a
   * `series[].field` of the chart. A pie / donut hides categories (values of its x column, which
   * only the data knows): those names are not checked, and the chart ignores the ones it lacks.
   */
  hiddenSeries?: Record<string, string[]>;
  /**
   * Section id → whether a collapsible section is open (v0.3). Overrides `defaultOpen`. Unknown
   * ids, sections that are not `collapsible` and non-boolean values are dropped with
   * `section_state_invalid`; of the `true` entries of one `accordionGroup` only the first in
   * document order stays.
   */
  /**
   * The sort and the hidden series of each replica of a `repeat`:
   * `repeat[repeatId][n]`, `n` counting from "1" in value order.
   */
  repeat?: Record<string, Record<string, { sort?: SortSpec[]; hiddenSeries?: string[] }>>;
  openSections?: Record<string, boolean>;
}

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

export interface ResolverQuery {
  sourceKey: string;
  /** 0-based page number (the first page is 0). */
  page: number;
  pageSize: number;
  sort?: SortSpec[];
  /** "export" (v0.2) is a CSV export that reads every page. Reject a value you do not know. */
  purpose: "screen" | "print" | "export";
  /** Filters that apply to this source (v0.2); omitted when there are none. */
  filters?: ResolvedFilter[];
  signal: AbortSignal;
}

export interface ResolverResult {
  rows: Row[];
  /** Total number of rows; required with page numbers. */
  total: number;
}

export type Resolver = (query: ResolverQuery) => Promise<ResolverResult>;

/**
 * Query of a cursor-paged source (`paging: "cursor"`, v0.3). The first page has no `cursor`.
 * "print" is a real print (the print button and `target="print"`) only; the slide screen and the
 * page preview are "screen". Reject a `purpose` you do not know.
 */
export interface CursorResolverQuery {
  sourceKey: string;
  pageSize: number;
  sort?: SortSpec[];
  purpose: "screen" | "print" | "export";
  filters?: ResolvedFilter[];
  signal: AbortSignal;
  /** The `nextCursor` of the previous page; omitted for the first page. */
  cursor?: string;
}

/** `nextCursor: null` ends the data; a cursor that is not a string or is over 4,096 characters stops reading (`cursor_invalid`). */
export interface CursorResolverResult {
  rows: Row[];
  nextCursor: string | null;
  /** When known; without it the table counts the rows it has read. */
  total?: number;
}

export type CursorResolver = (query: CursorResolverQuery) => Promise<CursorResolverResult>;

/**
 * Query of a source that returns all its rows at once (`paging: "none"`). There is no page, sort or
 * filter: the Renderer sorts and filters the rows it gets. "print" is a real print only.
 */
export interface RowsResolverQuery {
  sourceKey: string;
  purpose: "screen" | "print";
  signal: AbortSignal;
}

export interface RowsResolverResult {
  rows: Row[];
}

export type RowsResolver = (query: RowsResolverQuery) => Promise<RowsResolverResult>;

/** State of one row of a paged ref dataset on screen. */
export type RowState =
  | { state: "loaded"; row: Row }
  | { state: "pending" }
  | { state: "failed"; error: unknown };

/**
 * Data given to a block. Every variant has `kind`, `status` and `columns`; `total` is the row
 * count (undefined for ref data until the first page arrives). Rows are an array for inline
 * and print data; ref data on screen is read row by row with `getRow` (it may be 100k rows).
 */

/** Inline data on screen: all rows are present, already sorted by the effective sort. */
export interface InlineDatasetState {
  kind: "inline";
  status: "ready" | "empty";
  columns: Column[];
  rows: readonly Row[];
  total: number;
  sort: SortSpec[];
  setSort(sort: SortSpec[]): void;
}

/** Ref data on screen: rows are fetched page by page as the table asks for them. */
export interface RefDatasetState {
  kind: "ref";
  /** "loading" until the first page (and so `total`) is known. */
  status: "loading" | "ready" | "empty" | "error";
  columns: Column[];
  total: number | undefined;
  sort: SortSpec[];
  setSort(sort: SortSpec[]): void;
  getRow(index: number): RowState;
  /** Ask for rows [start, end). Fetches missing pages; far pages may be evicted. */
  ensureRange(start: number, end: number): void;
  /** Error of the first page, when status is "error". */
  error?: unknown;
  /** Re-fetch failed pages in the current window. */
  retry(): void;
}

/** Data in the print tree (button print, `target="print"`, or the Ctrl+P snapshot). */
export interface PrintDatasetState {
  kind: "print";
  status: "loading" | "ready" | "empty" | "error";
  columns: Column[];
  /** At most `print.maxRows` rows, in the effective sort order. */
  rows: readonly Row[];
  /** Total rows in the dataset (for 「他 N 件」). */
  total: number;
  /** total - rows.length when rows were cut by maxRows. */
  omitted: number;
  /** false for the Ctrl+P snapshot of a ref dataset (only already-loaded rows). */
  complete: boolean;
  error?: unknown;
  /**
   * Ask the dataset again. There only for a `url` dataset on screen (slides included) whose call
   * failed: never in a print tree (`target="print"`, the page preview), a print snapshot or an export.
   */
  retry?: () => void;
}

export type DatasetState = InlineDatasetState | RefDatasetState | PrintDatasetState;

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

export interface Formatters {
  /** Effective locale (locale prop > meta.locale > "en-US"). */
  locale: string;
  /** Effective time zone (meta.timezone > "UTC"). */
  timeZone: string;
  /** Number with an optional format (currency falls back to meta.currency). `null` → "—". */
  number(value: number | null, format?: Format): string;
  /** "YYYY-MM-DD" as a calendar day (never shifted by time zone). */
  date(value: string, format?: Format): string;
  /** ISO 8601 with offset, shown in `timeZone`. */
  datetime(value: string, format?: Format): string;
  /** Any cell by its column type and format. Missing or invalid → "—". */
  cell(value: unknown, column: Column): string;
}

// ---------------------------------------------------------------------------
// Blocks
// ---------------------------------------------------------------------------

export type SettleStatus = "success" | "empty" | "error";

/** What every block component receives, built-in or custom (design ch.13). */
export interface BlockComponentProps<P = unknown> {
  block: {
    id: string;
    type: string;
    title?: string;
    description?: string;
    dataset?: string;
    props: P;
  };
  data?: DatasetState;
  mode: Mode;
  target: Target;
  tier: Tier;
  format: Formatters;
  /** Readiness: call once the block shows its final content (success / empty / error). */
  reportSettled(status: SettleStatus): void;
}

export interface BlockDefinition<S extends z.ZodType = z.ZodType> extends SchemaBlockDefinition<S> {
  readonly name: string;
  readonly props: S;
  component: ComponentType<BlockComponentProps<z.output<S>>>;
  /**
   * Async blocks must call `reportSettled`. Others settle after their first commit; one with a dataset, once its
   * data is in or has failed.
   */
  async: boolean;
}

// ---------------------------------------------------------------------------
// Renderer
// ---------------------------------------------------------------------------

/** Diagnostic codes added by the renderer (capabilities of this version, runtime problems). */
export type RendererDiagnosticCode =
  | "unsupported_mode" // no longer emitted (mode="slides" before v0.4); kept: codes are only added
  | "unsupported_dataset" // url dataset before v0.5 → blocks fall back
  | "unsupported_chart_type" // reserved chartType → block falls back
  | "unsupported_control" // control "segmented" → tabs
  | "filters_ignored" // filters before v0.2
  | "filter_state_unknown" // a filter state value for an id the document does not have
  | "filter_state_invalid" // a filter state value that does not fit its filter → discarded
  | "resolver_missing" // ref dataset without a resolver → blocks fall back
  | "cell_type_mismatch" // a cell does not match its column type (one per column)
  | "ready_timeout" // a block did not settle within readyTimeout
  // A block kind whose stub is still in `PENDING_BLOCKS` (not drawn yet) → falls back. One per kind
  // for every mode, so its path and blockId name the first such node in the document, which may be
  // hidden in the current mode. Unregistered `custom` names arrive from the parser as
  // `unknown_custom_block` instead.
  | "unsupported_block"
  // v0.3
  | "palette_invalid" // the `palette` or `printPalette` prop is invalid → that prop is ignored
  | "message_invalid" // a `messages` value that is not a string → ignored
  | "image_src_blocked" // an image `src` whose origin is not in `imageOrigins` (or not https)
  | "image_load_failed" // an image that did not load → alt text in its frame
  | "kpi_comparisons_truncated" // more comparisons than the card shows
  | "chart_value_skipped" // a chart value that cannot be drawn (not a finite number…)
  | "chart_annotation_unmatched" // an annotation that matches no x value / series
  | "series_state_invalid" // `state.hiddenSeries` entry with an unknown block id or a wrong shape
  | "section_state_invalid" // `state.openSections` entry with an unknown section id or a non-boolean
  | "table_group_ref_limited" // `groupBy` on a ref table: no heading rows, no subtotals
  | "table_subtotal_unmatched" // a `subtotals` group that no row has
  | "cursor_invalid" // a `nextCursor` that is not a string or is over 4,096 characters
  | "cursor_repeated" // the resolver returned a cursor that repeats any earlier cursor in the chain
  | "edit_handler_missing" // `editable` without `onBlockEdit`
  | "slide_block_overflow" // a block taller than a slide
  | "slide_template_ignored" // `layout.slides.template` that does not fit its blocks
  | "chart_adapter_error" // the chart adapter threw, or its colours could not be resolved → fallback
  | "chart_option_unsupported" // an option or mark the chart adapter cannot draw → ignored
  // v0.5
  | "slot_error" // a `slots` component threw → the default look for that slot of that block
  | "initial_data_unused" // an `initialData` entry that matches no request (development only)
  | "url_not_allowed" // a `url` dataset outside `allowedUrls` → fallback
  | "url_handler_missing" // a `url` dataset without `urlHandler` → fallback
  | "repeat_truncated" // a `repeat` has more values than it draws (`omittedRows`)
  | "claim_mismatch" // the four `claim_*`: what `checkClaims` of the schema package found
  | "claim_row_not_found"
  | "claim_invalid"
  | "claim_unverifiable"
  // v0.9
  | "dataset_rows_truncated" // a url dataset returned more rows than the limits → the first ones are used
  | "string_too_long" // a cell of a url dataset over `maxStringLength` → null
  | "chart_points_limit_exceeded" // rows × series over `maxPointsPerChart` → a notice instead of the chart
  | "slides_limit_exceeded" // more slides than `maxSlides` → the first ones are shown
  | "markdown_too_complex"; // text too long, too nested or too slow to format → shown in full, undecorated

export interface RendererDiagnostic extends Omit<Diagnostic, "code"> {
  code: RendererDiagnosticCode;
}

export type DistillErrorEvent =
  /** The document cannot be read at all; the renderer shows one fallback. */
  | { kind: "fatal"; diagnostics: Diagnostic[] }
  /** Parser and renderer diagnostics, once per document / mode change. */
  | { kind: "diagnostics"; diagnostics: (Diagnostic | RendererDiagnostic)[] }
  /** A block threw while rendering; it shows a fallback. */
  | { kind: "render"; blockId: string; error: unknown }
  /**
   * A CSV export failed for a reason nobody else reports: building or saving the file, or the rows
   * could not be asked for at all (e.g. the dataset has no rows to export). A failing resolver is
   * `resolver` (or the `resolver_missing` diagnostic), never both. An abort is not a failure.
   * The table block is still shown, and says on screen that the export failed (inline and `ref`
   * tables alike, whether or not `onError` is set).
   */
  | { kind: "export"; blockId: string; error: unknown }
  /** A resolver call failed. */
  | { kind: "resolver"; blockId: string; sourceKey: string; error: unknown };

export interface ReadyInfo {
  /** Blocks that settled with "error" or timed out. Same value as `data-distill-errors`. */
  errors: number;
}

export interface DistillRendererProps {
  /** A document object (parsed JSON). Validated internally; invalid blocks fall back. */
  document: unknown;
  mode?: Mode;
  target?: Target;
  theme?: Theme;
  resolvers?: Record<string, Resolver>;
  blocks?: readonly BlockDefinition[];
  /** Overrides meta.locale. */
  locale?: string;
  onReady?(info: ReadyInfo): void;
  onError?(event: DistillErrorEvent): void;
  /** Controlled state. Without it the renderer keeps its own state. */
  state?: DistillState;
  /** Initial state when uncontrolled. */
  defaultState?: Partial<DistillState>;
  onStateChange?(state: DistillState): void;
  /** Milliseconds before an unsettled block counts as an error. Default 10000. */
  readyTimeout?: number;
  /** Scroll container for virtual tables on narrow screens. Without it they scroll inside their own block. */
  scrollElement?: HTMLElement | null;
  /** Added to the root element only. */
  className?: string;
  /**
   * Lets users export tables as CSV (v0.2). Default false. Turning it on is an authorization
   * decision: a resolver that ignores `purpose` answers an export like a screen request.
   */
  csvExport?: boolean;

  // ----- v0.3 -----

  /** Series colours: a preset name or 1–12 colours. A document `theme.palette` wins unless `allowDocumentTheme` is false. */
  palette?: PalettePreset | readonly string[];
  /**
   * The colours of every print route (the print button, `target="print"`, Ctrl+P, the page preview), always the
   * light ones. It wins over the document's `theme.palette` and over `palette`. Omitted: as on screen.
   */
  printPalette?: PalettePreset | readonly string[];
  /** Omitted: as v0.1 (the host's dark class decides). "auto" follows the OS (screen only; print is always light). */
  colorScheme?: "light" | "dark" | "auto";
  /** Whether the document's `theme` may override `palette` / `colorScheme`. Default true. */
  allowDocumentTheme?: boolean;
  /** Overrides single messages of the locale's text. Values are shown as text, never as HTML. */
  messages?: Partial<Messages>;
  /** Default "comfortable". Print ignores it. */
  density?: "comfortable" | "compact";
  /** Default "ltr". "auto" is rtl for ar / he / fa / ur locales. */
  dir?: "ltr" | "rtl" | "auto";
  /** https origins (e.g. "https://cdn.example.com") an image block may load from. Default none. */
  imageOrigins?: readonly string[];
  /** Resolvers of `paging: "cursor"` datasets, by `sourceKey`. */
  cursorResolvers?: Record<string, CursorResolver>;
  /** Resolvers of `paging: "none"` datasets, by `sourceKey`. */
  rowsResolvers?: Record<string, RowsResolver>;
  /** Shows the edit UI on insight and callout blocks (needs `onBlockEdit`). Default false. */
  editable?: boolean;
  /** Called with the edit the viewer saved; apply it with `applyBlockEdit` from the schema package. */
  onBlockEdit?: (edit: BlockEdit) => void | Promise<void>;
  /** Shows a text badge for `reviewStatus` ("AI" / reviewed / edited). Default false. */
  reviewBadge?: boolean;
  /** Marks insights whose claims do not match the data. Default false; never printed. */
  showClaimWarnings?: boolean;
  /**
   * Chart libraries asked before the built-in Recharts adapter, in order; the first whose `supports` answers true
   * draws the chart. Compared element by element, so an array literal does not redraw; keep the adapters themselves
   * (and their `component`) defined outside render.
   */
  chartAdapters?: readonly ChartAdapter[];

  // ----- v1 (M4) -----

  /** Shows where A4 pages break in a report on screen. Default false. */
  pagePreview?: boolean;
  /** Called when presenting slides starts or ends. */
  onPresentingChange?: (presenting: boolean) => void;

  // ----- v0.5 (M5) -----
  /** Replaces the block heading and the loading / empty / error displays. */
  slots?: DistillSlots;
  /** A click (or Enter) on a chart mark, table row or KPI item. Screen only. */
  onBlockClick?: (event: BlockClickEvent) => void;
  /** Rows the server already fetched for the first display. */
  initialData?: InitialData;
  /** Fetches `url` datasets. The library never calls `fetch` itself (ADR 0001). */
  urlHandler?: (request: UrlRequest) => Promise<UrlResult>;
  /** Prefixes a `url` dataset must match. Default `[]`: every URL is refused. */
  allowedUrls?: readonly string[];

  // ----- v0.9 (M9) -----
  /**
   * Size limits that replace `DEFAULT_LIMITS` of the schema package. Give `getInitialQueries` the
   * same ones. A value that cannot be used is ignored, with a warning in development.
   */
  limits?: Partial<DistillLimits>;
}

// ---------------------------------------------------------------------------
// v0.5: slots, block clicks, prefetched rows and `url` datasets (design v1/m5.md 3.3 - 3.6)
// ---------------------------------------------------------------------------

/** Synchronous components; they do not count towards `ready`. */
export type DistillSlots = {
  blockHeader?: ComponentType<BlockHeaderSlotProps>;
  blockLoading?: ComponentType<BlockStateSlotProps>;
  blockEmpty?: ComponentType<BlockStateSlotProps>;
  blockError?: ComponentType<BlockErrorSlotProps>;
};

export type SlotBlockInfo = {
  id: string;
  type: string;
  title?: string;
  description?: string;
  mode: Mode;
  target: Target;
  tier: Tier;
};

/** `children` of every slot is the default display, which the slot may wrap. */
export type BlockHeaderSlotProps = SlotBlockInfo & {
  headingLevel: 2 | 3 | 4 | 5 | 6;
  children: ReactNode;
};

export type BlockStateSlotProps = SlotBlockInfo & { children: ReactNode };

export type BlockErrorSlotProps = SlotBlockInfo & {
  children: ReactNode;
  /** Only when fetching a `ref` / `url` dataset failed. */
  retry?: () => void;
};

/**
 * The replica of a `repeat` a click came from: its number (from 1) and value. The event's `blockId`
 * is then the repeat's.
 */
type ReplicaOrigin = { index: number; value: string | number | boolean };

/** `kind` may get new values within v1. `row` is a frozen plain copy. */
export type BlockClickEvent =
  | {
      kind: "chart_mark";
      blockId: string;
      blockType: "chart";
      row: Readonly<Row>;
      field: string;
      native: MouseEvent | KeyboardEvent | PointerEvent;
      repeat?: ReplicaOrigin;
    }
  | {
      kind: "table_row";
      blockId: string;
      blockType: "table";
      row: Readonly<Row>;
      index: number;
      native: MouseEvent | KeyboardEvent | PointerEvent;
      repeat?: ReplicaOrigin;
    }
  | {
      kind: "kpi_item";
      blockId: string;
      blockType: "kpi_grid";
      index: number;
      native: MouseEvent | KeyboardEvent | PointerEvent;
      repeat?: ReplicaOrigin;
    };

export type InitialData = { query: InitialQuery; result: ResolverResult }[];

export type UrlRequest = {
  url: string;
  format: "json" | "csv";
  datasetKey: string;
  purpose: "screen" | "print";
  signal: AbortSignal;
};

export type UrlResult = { rows: Row[] };

/** Imperative handle (`ref` of `DistillRenderer`). */
export interface DistillHandle {
  /** Runs the print pipeline (design ch.7). Resolves after the print dialog closes. */
  print(): Promise<void>;
  getState(): DistillState;
  /**
   * Starts presenting slides (full screen when the browser allows it). `mode: "slides"` only.
   * While an edit form of the deck holds an unsaved draft it focuses the changed field instead.
   */
  startPresenting(): Promise<void>;
  stopPresenting(): void;
  /** Moves to a slide (0-based), clamped to the slides there are. An unsaved draft holds it the same way. */
  goToSlide(index: number): void;
}

export type PrintStatus = "idle" | "preparing" | "printing";

export interface UseDistillPrint {
  print(): Promise<void>;
  status: PrintStatus;
}
