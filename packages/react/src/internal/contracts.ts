/**
 * Internal contracts between the parts of the renderer (stage 0 of M1, assumption A1).
 * Stage 1 workers implement these; changing a signature here needs the orchestrator.
 *
 *   renderer (T1.1) ──provides──▶ RenderContext, BlockFrame
 *   layout + containers (T1.2) ──implement──▶ ResolveSpan, PairForReport, ContainerComponentProps
 *   readiness (T1.3) ──implements──▶ ReadinessController, useBlockSettle
 *   data (T1.4) ──implements──▶ DataStore, useDataset
 *   i18n (T1.5) ──implements──▶ CreateFormatters, messages
 *   blocks (T1.6–T1.9) ──receive──▶ BlockComponentProps (public type) + useBlockEnvironment()
 *   ui (T1.11) ──implements──▶ the *Props below
 *   print (T2.1, T2.2) ──implement──▶ PrintSeams (stage 2 never edits renderer/**)
 *
 * Rules that every part follows:
 *
 * R1 Prop identity. `blocks` and `resolvers` are often written inline (`blocks={[funnel]}`,
 *    `resolvers={{ orders }}`). A new array / object identity must not re-parse the document,
 *    refetch data or start a readiness generation. Blocks are compared element by element;
 *    resolvers are read through a ref (latest function wins, no dependency).
 *    `document` is compared by identity (pass a stable object); `state` is compared by value.
 * R2 Diagnostics. Static diagnostics (parser + capability checks) are computed together with
 *    the parse and emitted once, in one effect, per (document, effective mode) change.
 *    Runtime diagnostics (cell_type_mismatch, ready_timeout, resolver errors) go through
 *    `report()` / `emit()` from effects or callbacks, never during render (StrictMode safe),
 *    deduplicated by code + path.
 * R3 Visibility. A block hidden by `visibility` for the effective mode is not mounted, is not
 *    paired in the report flow, is not a switch candidate and never registers for readiness.
 *    Everyone uses `visibleNodes()` from layout (T1.2) for this.
 * R4 Sort. The effective sort of a table has one owner: `resolveEffectiveSort()` in data (T1.4).
 *    The frame calls it; nobody else sanitizes or merges `state.sort` and `defaultSort`.
 * R5 maxRows. `print.maxRows` applies to tables only (ADR 0002). Other blocks in the print
 *    tree get every row of their dataset.
 */
import type {
  BlockNode,
  DatasetEntry,
  Diagnostic,
  Layout,
  Meta,
  OkBlockNode,
  ParsedDocument,
} from "@8sk-tty/distill-schema";
import type { ComponentType, ReactNode, RefObject } from "react";
import type {
  BlockComponentProps,
  BlockDefinition,
  DatasetState,
  DistillErrorEvent,
  DistillState,
  FilterValue,
  Formatters,
  Mode,
  ReadyInfo,
  RendererDiagnostic,
  ResolvedFilter,
  Resolver,
  Row,
  SettleStatus,
  SortSpec,
  Target,
  Theme,
  Tier,
} from "../types.ts";

// ---------------------------------------------------------------------------
// Renderer context (T1.1)
// ---------------------------------------------------------------------------

/** Mode after capability fallback: "slides" is rendered as "report" in v0.1. */
export type EffectiveMode = Exclude<Mode, "slides">;

export type LeafBlockType = "kpi_grid" | "chart" | "table" | "insight" | "markdown";
export type ContainerBlockType = "grid" | "switch";

const LEAF_BLOCK_TYPES: Record<LeafBlockType, true> = {
  kpi_grid: true,
  chart: true,
  table: true,
  insight: true,
  markdown: true,
};

/** False for containers, custom blocks and the schema's block types that are not drawn yet. */
export function isLeafBlockType(type: string): type is LeafBlockType {
  return Object.hasOwn(LEAF_BLOCK_TYPES, type);
}

export interface BuiltinBlock {
  component: ComponentType<BlockComponentProps<any>>;
  /** Whether the block reports settlement itself (else: settled after first commit). */
  async: boolean | ((node: OkBlockNode, data: DatasetState | undefined) => boolean);
}

export interface BlockRegistry {
  leaves: Record<LeafBlockType, BuiltinBlock>;
  containers: Record<ContainerBlockType, ComponentType<ContainerComponentProps<any>>>;
  custom: ReadonlyMap<string, BlockDefinition>;
}

export interface RenderContextValue {
  document: ParsedDocument;
  mode: EffectiveMode;
  target: Target;
  theme: Theme;
  tier: Tier;
  formatters: Formatters;
  state: DistillState;
  setSwitch(blockId: string, candidateId: string): void;
  setSort(blockId: string, sort: SortSpec[]): void;
  /** Changes one filter (an empty value clears it). Unknown ids and wrong shapes are ignored. */
  setFilter(filterId: string, value: FilterValue): void;
  /** Like `setFilter` for several filters at once: `onStateChange` is called once. */
  setFilters?(changes: readonly (readonly [filterId: string, value: FilterValue])[]): void;
  /** The `csvExport` prop (default false). */
  csvExport: boolean;
  registry: BlockRegistry;
  /** Adds a renderer diagnostic (deduplicated by code + path) and forwards it through onError. */
  report(diagnostic: RendererDiagnostic): void;
  emit(event: DistillErrorEvent): void;
  scrollElement: HTMLElement | null | undefined;
}

/**
 * The renderer wraps every node in a frame. The frame owns, in this order:
 * visibility (`block.visibility` vs mode) → error boundary → capability checks →
 * data (`useDataset`) → readiness registration (`useBlockSettle`) → the block component,
 * or the Fallback when the node is invalid / unsupported / its data is unusable.
 * Hidden blocks are not mounted and never register for readiness.
 */
export interface BlockFrameProps {
  node: BlockNode;
}

/** Fallback reasons the frame can show (the UI part renders them). */
export type FallbackKind =
  | "invalid"
  | "unsupported"
  | "missing-resolver"
  | "data-error"
  | "render-error";

// ---------------------------------------------------------------------------
// Containers + layout (T1.2)
// ---------------------------------------------------------------------------

export interface ContainerComponentProps<P = unknown> extends BlockComponentProps<P> {
  /** Children already filtered with `visibleNodes()` for the effective mode (R3). */
  childNodes: readonly BlockNode[];
  /** Renders a child through its BlockFrame, telling it the width the container gives it. */
  renderChild(node: BlockNode, width: SpanWidth): ReactNode;
}

/**
 * R3: filters out blocks hidden for the mode and, with a tier, by `layout.narrow.hidden` /
 * `layout.medium.hidden` (invalid nodes are kept: they show a fallback).
 */
export type VisibleNodes = (
  nodes: readonly BlockNode[],
  mode: EffectiveMode,
  tier?: Tier,
) => BlockNode[];

export interface ResolvedLayout {
  /** Columns out of 12. */
  span: number;
  /** `layout.*.order`; undefined = keep the document order. */
  order: number | undefined;
  /** Only the narrow / medium overrides can hide. */
  hidden: boolean;
}

/** Applies every override: narrow / medium > mode (dashboard / report) > base colSpan. */
export type ResolveLayout = (
  layout: Layout | undefined,
  mode: EffectiveMode,
  tier: Tier,
) => ResolvedLayout;

/** What a section tells the blocks inside it (ADR 0002 D-4). */
export interface SectionContext {
  /** Number of the nearest numbered section around the block ([1, 2] is "1.2"); [] if none. */
  numberPath: readonly number[];
  /** Sections with a heading around the block, 0 outside any. Its heading is h(2 + depth), max h6. */
  depth: number;
}

/**
 * What built-in blocks may read besides `BlockComponentProps` (custom blocks get only the
 * public props). Provided by the BlockFrame from the container's `renderChild` width.
 */
export interface BlockEnvironment {
  /** Width given by the container; the chart picks `PRINT_CHART.full / half` from it. */
  width: SpanWidth;
  scrollElement: HTMLElement | null | undefined;
  messages: Messages;
}

export type UseBlockEnvironment = () => BlockEnvironment;

/**
 * Width of a block. Screen grids use 12 columns; the report flow (print, and report on
 * medium / wide screens) uses full or half width (design ch.9 table).
 */
export type SpanWidth = { kind: "grid"; span: number } | { kind: "flow"; width: "full" | "half" };

/**
 * Precedence (ADR 0002): narrow / medium overrides > mode overrides (dashboard / report) >
 * base colSpan. This one does not apply the narrow / medium overrides; `ResolveLayout` does.
 */
export type ResolveSpan = (
  layout: Layout | undefined,
  mode: EffectiveMode,
  tier: Tier,
) => SpanWidth;

/** Report flow: half-width blocks pair up front to back; an odd one stays half width, left. */
export type PairForReport = <T>(
  items: readonly { item: T; width: "full" | "half" }[],
) => (readonly [T] | readonly [T, T])[];

/** Thresholds of the container query (design ch.9). */
export const TIER_BREAKPOINTS = { narrow: 640, medium: 1024 } as const;

// ---------------------------------------------------------------------------
// Readiness (T1.3)
// ---------------------------------------------------------------------------

/**
 * A generation starts on mount and whenever the document, effective mode, target or state
 * changes. Registrations and settlements of an older generation are ignored.
 * Ready = every registered block of the current generation settled, then
 * `document.fonts.ready`, then two animation frames. A block not settled after
 * `readyTimeout` counts as an error (diagnostic `ready_timeout`).
 */
export interface ReadinessController {
  generation: number;
  register(key: string): SettleHandle;
}

export interface SettleHandle {
  settle(status: SettleStatus): void;
  unregister(): void;
}

export interface ReadinessProviderProps {
  /** Any value that changes when a new generation must start. */
  generationKey: unknown;
  timeout: number;
  rootRef: RefObject<HTMLElement | null>;
  onReady(info: ReadyInfo): void;
  onTimeout(blockKeys: string[]): void;
  children: ReactNode;
}

/**
 * Registers the calling block for the current generation and returns `reportSettled`.
 * When `async` is false the hook settles "success" after the first commit by itself.
 *
 * Carry-over: `inputs` lists what the block's output depends on (block props, data identity,
 * width, mode, target, tier), compared element by element with Object.is. When a new
 * generation starts and the inputs are unchanged since the block last settled, its last
 * status is carried over and it does not need to report again (e.g. a chart in another tab
 * when the switch changes). Changed inputs reset the block to "unsettled".
 *
 * A ref table counts as settled when the first range it asked for is loaded or failed;
 * later scrolling never unsettles it. In the print tree it settles when the print fetch ends.
 */
export type UseBlockSettle = (
  key: string,
  async: boolean,
  inputs: readonly unknown[],
) => (status: SettleStatus) => void;

// ---------------------------------------------------------------------------
// Data (T1.4)
// ---------------------------------------------------------------------------

/**
 * One store per renderer instance. It owns every resolver call, the page cache, cancellation
 * and staleness. Two blocks on the same ref dataset with the same sort and filters share
 * requests.
 *
 * Cache key of a page: (sourceKey, page, pageSize, sort, filters, purpose), with the filters
 * serialized by `filtersKey`. A request carries the generation of its (dataset, sort, filters);
 * a result whose generation is not current is dropped. Changing the sort or the filters aborts
 * in-flight requests and starts again from the first page.
 *
 * Screen window: pages within `KEPT_PAGES_AROUND` of the visible range are kept, others are
 * evicted and re-fetched on return. A failed page stays "failed" and is retried when it is
 * asked for again or on `retry()`.
 */
export interface DataStoreOptions {
  datasets: Record<string, DatasetEntry>;
  resolvers: Record<string, Resolver>;
  onResolverError(blockId: string, sourceKey: string, error: unknown): void;
  report(diagnostic: RendererDiagnostic): void;
}

export interface DataRequest {
  blockId: string;
  datasetKey: string;
  /**
   * "screen": inline rows / ref paging.
   * "print": button print and `target="print"`: fetch up to maxRows with purpose "print".
   * "snapshot": Ctrl+P; synchronous, inline up to maxRows, ref = rows already loaded.
   */
  purpose: "screen" | "print" | "snapshot";
  /** print.maxRows (default 500; 0 = no rows, only the count). */
  maxRows: number;
  /** Effective sort: sanitizeTableSort(displayed, state.sort[id] ?? defaultSort ?? []). */
  sort: SortSpec[];
  /** Filters bound to this dataset that have a value; [] when none. Part of the cache key. */
  filters: ResolvedFilter[];
  setSort(sort: SortSpec[]): void;
}

export type UseDataset = (request: DataRequest | undefined) => DatasetState | undefined;

/**
 * Equal filters give an equal string, whatever their object key order and the order of `in`
 * values; no filters give "".
 */
export function filtersKey(filters: readonly ResolvedFilter[]): string {
  if (filters.length === 0) return "";
  return JSON.stringify(
    filters.map((f) => [
      f.id,
      f.type,
      f.conditions.map((c) => [
        c.field,
        c.op,
        c.op === "range"
          ? [c.value.gte ?? null, c.value.lt ?? null]
          : c.op === "in"
            ? c.value.map((v) => JSON.stringify(v)).sort()
            : c.value,
      ]),
    ]),
  );
}

/**
 * Rows of a dataset for CSV export (ADR 0002 D-6); the data layer implements it. A ref dataset is
 * read page by page from 0 with purpose "export", without evicting screen pages, until the rows
 * reach min(latest `total`, `cap`). It rejects when aborted, or when any page (the last one
 * included, an empty one too) has fewer rows than min(page size, that page's `total` - rows so far,
 * `cap` - rows so far). A total that shrinks cuts the rows to the new total. An inline dataset
 * gives every row, whatever `cap` is.
 * A failure of the resolver (not an abort) is also reported like a failed page on screen:
 * `onResolverError`, or the diagnostic `resolver_missing`, both naming `blockId`; `onReported` is
 * then called once, after it. Any other rejection (an unknown dataset, a request that cannot be
 * built, no provider) has told nobody, and `onReported` is not called: the caller reports it.
 */
export type CollectRows = (
  datasetId: string,
  options: {
    cap: number;
    /** The block that asks. */
    blockId?: string;
    sort?: SortSpec[];
    filters?: ResolvedFilter[];
    signal?: AbortSignal;
    /** Called when the failure that is about to reject has just been reported (see above). */
    onReported?: () => void;
  },
) => Promise<{ rows: readonly Row[]; total: number; truncated: boolean }>;

/**
 * R4: the one place that computes a table's sort: `sanitizeTableSort(displayed,
 * stateSort ?? defaultSort ?? [])`, where `displayed` = `props.columns` (non-empty) or all
 * column keys. Non-table blocks get [].
 */
export type ResolveEffectiveSort = (
  block: OkBlockNode["block"],
  columns: readonly { key: string }[],
  stateSort: readonly SortSpec[] | undefined,
) => SortSpec[];

// ---------------------------------------------------------------------------
// Print paths (T2.1, T2.2). What each path gives the blocks:
//
// | path                     | mode              | target | tier  | data purpose | html marker | data store            |
// |--------------------------|-------------------|--------|-------|--------------|-------------|-----------------------|
// | screen                   | prop (slides→report) | screen | measured | screen    | no          | the renderer's        |
// | print button (handle)    | report            | print  | print | print        | yes, while running | same store (offscreen tree mounted inside the renderer) |
// | target="print" mount     | prop              | print  | print | print        | yes, while mounted | the renderer's |
// | Ctrl+P (beforeprint)     | prop              | print  | print | snapshot     | no (host stays visible, ADR 0003) | the screen tree's store |
//
// The renderer calls these seams; stage 0 ships stubs, stage 2 implements them in print/**.
// ---------------------------------------------------------------------------

export interface PrintPipelineOptions {
  rootRef: RefObject<HTMLElement | null>;
  /** Renders the document as a print tree (mode report, target print) for the offscreen copy. */
  renderPrintTree(): ReactNode;
}

export interface PrintPipeline {
  /** Implements `DistillHandle.print()`. */
  print(): Promise<void>;
  /** Offscreen print tree to mount inside the renderer while printing (null otherwise). */
  portal: ReactNode;
}

/** T2.1: `print/pipeline` — button print. */
export type UsePrintPipeline = (options: PrintPipelineOptions) => PrintPipeline;

/** T2.2: `print/fallback` — true between beforeprint and afterprint (Ctrl+P snapshot render). */
export type UseBrowserPrintSnapshot = () => boolean;

/** T2.1: `print/pipeline` — sets / clears `html[data-distill-printing]` while `active`. */
export type UsePrintingMarker = (active: boolean) => void;

// ---------------------------------------------------------------------------
// i18n (T1.5)
// ---------------------------------------------------------------------------

export type CreateFormatters = (options: { locale?: string | undefined; meta: Meta }) => Formatters;

/** UI strings shipped in ja and en (design ch.10). Overridable from v0.2 (`messages` prop). */
export interface Messages {
  loading: string;
  empty: string;
  error: string;
  retry: string;
  /** 「他 {count} 件」 */
  omittedRows: string;
  /** Ctrl+P note for ref tables: only loaded rows are printed. */
  printLoadedRowsOnly: string;
  /** 「表示中：{label}」 */
  currentCandidate: string;
  /** Banner when minRenderer is not met: 「Distill {version} 以上が必要です」 */
  rendererTooOld: string;
  invalidBlock: string;
  unsupportedBlock: string;
  missingResolver: string;
  /** Insight toggle, screen-reader action word while collapsed / expanded (the summary stays the name). */
  insightExpand: string;
  insightCollapse: string;
  /** Names of the two insight lists. */
  highlightsLabel: string;
  concernsLabel: string;
  /** Screen-reader words for the ▲ / ▼ of a KPI comparison. */
  kpiIncrease: string;
  kpiDecrease: string;
  /** Name of a table scroll region that has no block title. */
  tableRegion: string;
  /** Name of a sort button: 「{label}で並べ替え」. */
  sortBy: string;

  // Filter bar (v0.2, ADR 0002 D-5).
  /** Name of the filter bar. */
  filtersLabel: string;
  /** The button that opens / closes the collapsed bar (narrow tier). */
  filtersShow: string;
  filtersHide: string;
  /** How many filters are set, shown while the bar is collapsed. `{count}` */
  filtersActiveCount: string;
  filterApply: string;
  /** Clears one filter / all filters. */
  filterClear: string;
  filterClearAll: string;
  /** The "no restriction" choice of a select. */
  filterAll: string;
  filterSelectPlaceholder: string;
  /** Summary of a multi-select. `{count}` */
  filterSelectedCount: string;
  filterNoOptions: string;
  /** Labels of the two ends of a date range. */
  filterDateFrom: string;
  filterDateTo: string;
  /** Shown when the start of a date range is after its end. */
  filterDateOrder: string;
  filterSearchPlaceholder: string;

  // Applied-filter summary, in place of the bar in report mode and print (D-5).
  conditionsLabel: string;
  /** One filter and its value. `{label}` `{value}` */
  conditionItem: string;
  /** Between two items of the one-line summary. */
  conditionSeparator: string;
  /** Between the values of a multi-select, inside one item. */
  conditionValueSeparator: string;
  /** `{from}` `{to}` */
  conditionDateRange: string;
  /** A range with a start only. `{from}` */
  conditionDateFrom: string;
  /** A range with an end only. `{to}` */
  conditionDateTo: string;
  /** A search filter. `{value}` */
  conditionSearch: string;

  // Layout (D-3, D-4).
  /** The mark of a page break on the report screen. */
  pageBreak: string;
  /** A block that continues over pages: 「続き 2/3」. `{current}` `{total}` */
  continuedPage: string;

  // Table (D-6).
  /** Name of the toolbar above a table. */
  tableToolbar: string;
  csvExport: string;
  csvExporting: string;
  /** The export stopped at the row limit. `{count}` */
  csvTruncated: string;
  /** The export failed; no file was made. */
  csvFailed: string;
  /** The export finished and the file was made. */
  csvExported: string;
  /** Accessible name of the export button of a titled table. `{title}` */
  csvExportNamed: string;
  /** Name of the rows / cards toggle and its two choices. */
  tableView: string;
  tableViewRows: string;
  tableViewCards: string;
  /** Name of the sort select of the card view, its unsorted choice and its other choices. */
  sortSelect: string;
  sortDefault: string;
  /** `{label}` */
  sortAscending: string;
  /** `{label}` */
  sortDescending: string;
  /** Label of the total row. */
  totalRow: string;

  // Report cover (D-1).
  coverPeriod: string;
  coverAuthor: string;
  coverGeneratedAt: string;
  coverConfidentiality: string;
}

// ---------------------------------------------------------------------------
// UI parts (T1.11). Every part takes className-free props: styling stays inside Distill.
// ---------------------------------------------------------------------------

export interface CardProps {
  title?: string | undefined;
  description?: string | undefined;
  children?: ReactNode;
  /** Visual-only footer, e.g. 「他 N 件」 or a note. */
  footer?: ReactNode;
}

export interface BadgeProps {
  tone: "positive" | "negative" | "neutral";
  children: ReactNode;
}

export interface SkeletonProps {
  /** CSS height of the placeholder. */
  height?: number | string;
  lines?: number;
}

export interface FallbackProps {
  kind: FallbackKind;
  title?: string | undefined;
  message: string;
  blockId?: string | undefined;
  onRetry?: (() => void) | undefined;
}

export interface BannerProps {
  tone: "info" | "warning";
  children: ReactNode;
}

export interface ChoiceItem {
  id: string;
  label: string;
}

/** Tabs and Select share one shape (switch renders either). Keyboard + ARIA required. */
export interface ChoiceProps {
  label: string;
  items: readonly ChoiceItem[];
  value: string;
  onChange(id: string): void;
}

// ---------------------------------------------------------------------------
// DOM contract (attributes read by tests, print CSS and automated PDF)
// ---------------------------------------------------------------------------

export const ATTR = {
  root: "data-distill-root",
  ready: "data-distill-ready",
  errors: "data-distill-errors",
  mode: "data-distill-mode",
  target: "data-distill-target",
  tier: "data-distill-tier",
  theme: "data-ds-theme",
  block: "data-distill-block",
  blockStatus: "data-distill-status",
  /** On <html> while the print pipeline runs or a target="print" tree is mounted. */
  printing: "data-distill-printing",
  /**
   * Page break hints for print CSS, space separated: "before" (start a new page) and "avoid"
   * (do not split). Select with `[data-ds-break~="before"]`.
   */
  break: "data-ds-break",
  /** On a section: its nesting level, 1 = outermost (the `depth` it gives its children). */
  sectionLevel: "data-ds-section-level",
  /** On the heading print puts above a switch candidate. */
  candidateHeading: "data-ds-candidate-heading",
} as const;

export type { Diagnostic };
