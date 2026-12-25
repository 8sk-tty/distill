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
 *    The frame calls it; nobody else sanitizes or merges `state.sort`, `defaultSort`,
 *    `transform.sort` and the `groupBy` prefix. The data layer applies the rest of the block's
 *    `transform` itself for an inline dataset (its filters first, then the transform's filter, sort,
 *    limit and pick); the state it hands out already holds the transformed rows, and `pick` is the
 *    table's default columns.
 * R5 maxRows. `print.maxRows` applies to tables only (ADR 0002). Other blocks in the print
 *    tree get every row of their dataset.
 */
import type {
  BlockNode,
  DatasetEntry,
  Diagnostic,
  DistillLimits,
  Layout,
  Meta,
  OkBlockNode,
  ParsedDocument,
  Transform,
} from "@8sk-tty/distill-schema";
import type { ComponentType, ReactNode, RefObject } from "react";
import type {
  BlockComponentProps,
  BlockDefinition,
  BlockEdit,
  CursorResolver,
  RowsResolver,
  DatasetState,
  DistillErrorEvent,
  DistillState,
  FilterState,
  FilterValue,
  Formatters,
  InitialData,
  Mode,
  PalettePreset,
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
  UrlRequest,
  UrlResult,
} from "../types.ts";
import type { Messages } from "../i18n/messages-type.ts";

// ---------------------------------------------------------------------------
// Renderer context (T1.1)
// ---------------------------------------------------------------------------

/** The mode a tree is rendered in. Every value of the `mode` prop is rendered as itself. */
export type EffectiveMode = Mode;

export type LeafBlockType =
  | "kpi_grid"
  | "chart"
  | "table"
  | "insight"
  | "markdown"
  // v0.3 leaf blocks
  | "callout"
  | "image"
  | "divider";
export type ContainerBlockType = "grid" | "switch";

export const LEAF_BLOCK_TYPES: Record<LeafBlockType, true> = {
  kpi_grid: true,
  chart: true,
  table: true,
  insight: true,
  markdown: true,
  callout: true,
  image: true,
  divider: true,
};

/**
 * True for the built-in leaf blocks above, including the v0.3 callout / image / divider.
 * False for containers (grid, switch), custom blocks, `page_break` (a pending block of its own)
 * and any block kind a newer schema adds.
 */
export function isLeafBlockType(type: string): type is LeafBlockType {
  return Object.hasOwn(LEAF_BLOCK_TYPES, type);
}

export interface BuiltinBlock {
  component: ComponentType<BlockComponentProps<any>>;
  /**
   * Whether the block reports settlement itself (else: settled after first commit; with a dataset, once its data is
   * in or has failed).
   */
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

  // ----- v0.3 (M3 C2a). Every field has a value; defaults are noted. -----

  /**
   * Validated series colours (`#rrggbb`), already resolved (document theme > prop). `undefined`
   * means the v0.1 CSS-variable resolution. The root writes them as `--ds-series-N`.
   */
  palette: readonly string[] | undefined;
  /** The palette's preset, undefined for a custom list; left out: the default one. */
  preset?: PalettePreset;
  /** How many colours the series cycle over; left out: counted from `palette`. */
  colorCount?: number;
  /** The `dir` prop resolved against the locale: "auto" is rtl for ar / he / fa / ur. Default "ltr". */
  dir: "ltr" | "rtl";
  /** Default "comfortable". The print tree always has "comfortable" (print ignores density). */
  density: "comfortable" | "compact";
  /** Internal; always false in M3 (M4 connects it). The edit UI is hidden while it is true. */
  presenting: boolean;
  /** The `imageOrigins` prop (default []), compared by value. */
  imageOrigins: readonly string[];
  /** The `editable` prop (default false). The print tree always has false. */
  editable: boolean;
  /** The `onBlockEdit` prop, read through the renderer's `latest` ref (a new function is no change). */
  onBlockEdit: ((edit: BlockEdit) => void | Promise<void>) | undefined;
  /** The `reviewBadge` prop (default false). Print follows it too. */
  reviewBadge: boolean;
  /** Replaces the hidden series of a chart (state `hiddenSeries`; an empty list clears it). */
  setHiddenSeries(blockId: string, names: readonly string[]): void;
  /** `setSort` / `setHiddenSeries` of replica `n` of a `repeat` (`state.repeat`). */
  setReplicaSort(repeatId: string, n: number, sort: SortSpec[]): void;
  setReplicaHiddenSeries(repeatId: string, n: number, names: readonly string[]): void;
  /** Marks insights whose claims do not match the data (CL draws the mark). Default false. */
  showClaimWarnings?: boolean;
  /**
   * Opens or closes a collapsible section (state `openSections`). Containers/section-open.ts
   * decides what else changes (an `accordionGroup` closes its siblings).
   */
  setOpenSection(sectionId: string, open: boolean): void;
  /**
   * A plain per-section query: the `openSections` entry of this id, else the `defaultOpen` you pass. It
   * knows nothing of accordion groups, nesting or what renders, so it does not say whether a section is
   * shown. Use `isSectionOpen` (containers/section-open.ts) for that, and `openPathFor` + `setOpenSection`
   * to reveal a block.
   */
  openSectionFor(sectionId: string, defaultOpen: boolean): boolean;
  /**
   * The DOM id of a block (A-7), or undefined for an unknown id and always in the print tree
   * (the print copy lives in the same document, so it must not repeat an id). Pass the asking
   * node's `path`: a repeated block id (duplicate_id) belongs to the first node only.
   */
  blockDomId(blockId: string, path?: string): string | undefined;
  /** The locale's messages with the `messages` prop merged over them. Use this, never `getMessages`. */
  messages: Messages;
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
 * `layout.medium.hidden` (invalid nodes are kept: they show a fallback). `filters` is the checked
 * filter state (`state.filters`), for `when` (M5); it is not read yet.
 */
export type VisibleNodes = (
  nodes: readonly BlockNode[],
  mode: EffectiveMode,
  tier?: Tier,
  filters?: FilterState,
) => BlockNode[];

export interface ResolvedLayout {
  /** Columns out of 12. */
  span: number;
  /** `layout.*.order`; undefined = keep the document order. */
  order: number | undefined;
  /** Only the narrow / medium overrides can hide. */
  hidden: boolean;
  /** `layout.rowSpan` (1–6), whatever the mode and tier; undefined = one row. */
  rowSpan?: number | undefined;
  /** `layout.minHeight` in px (0–1200); undefined = no minimum. */
  minHeight?: number | undefined;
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
/** What one slide asks of a block it shows (m4.md 3.1 / 3.2). */
export interface SlideScope {
  /** Table rows of this slide: `[start, end)` of the rows in display order. */
  readonly rows?: readonly [start: number, end: number];
  /** The last slide of this block: the omitted-rows note and the total row go here. */
  readonly last: boolean;
  /** Size in px to draw a chart at, over its usual size. A print chart needs both. */
  readonly height?: number;
  readonly width?: number;
}

/** The scope of a node on the slide being drawn. Return the same object for the same input. */
export type SlideScopeLookup = (node: BlockNode) => SlideScope | undefined;

export interface BlockEnvironment {
  /** Set only inside a slide (`SlideScopeContext`). */
  readonly slide?: SlideScope | undefined;
  /** Width given by the container; the chart picks `PRINT_CHART.full / half` from it. */
  width: SpanWidth;
  scrollElement: HTMLElement | null | undefined;
  /** Merged messages (locale + the `messages` prop); `empty` is what this block says with no rows. */
  messages: Messages;
  // ----- v0.3 -----
  /** Resolved `dir` of the root. */
  dir: "ltr" | "rtl";
  density: "comfortable" | "compact";
  /** The block's DOM id (A-7); undefined in the print tree. */
  domId: string | undefined;
  /** See `RenderContextValue.palette`. */
  palette: readonly string[] | undefined;
  /** See `RenderContextValue`. */
  preset?: PalettePreset;
  colorCount?: number;
  imageOrigins: readonly string[];
  reviewBadge: boolean;
  /** Series this chart has hidden through the legend (state `hiddenSeries[block.id]`). */
  hiddenSeries: readonly string[];
  /** Sets the hidden series of this block. */
  setHiddenSeries(names: readonly string[]): void;
}

/**
 * What the frame asks the overlay (notes, edit UI) about one block before it builds the block's
 * props. `useBlockOverlay(node)` = compose(useBlockNotes, useEditSlot): each part adds its piece.
 * Everything is optional so a stub can return `{ notes: null }`.
 */
export interface BlockOverlay {
  /** Merged over the block's `props` (a provisional edit shows its saved text this way). */
  propsOverride?: Readonly<Record<string, unknown>>;
  /** Replaces the block's content (the edit form). */
  replaceContent?: ReactNode;
  /** Source and footnote lines, below the content. Shown in print too. */
  notes: ReactNode;
  /** The edit button and menu. Omitted in the print tree. */
  actions?: ReactNode;
}

export type UseBlockOverlay = (node: OkBlockNode) => BlockOverlay;

/**
 * Root theme (theme/index.ts, owned by T1). `resolveRootTheme` is pure and runs for both roots;
 * the print copy passes `target: "print"`, which forces the scheme to "light" and ignores "auto".
 * Resolution order: `printPalette` (print only) > document `theme` (when `allowDocumentTheme`) > prop > v0.1 CSS
 * variables.
 */
export type ColorSchemeSetting = "light" | "dark" | "auto";

export interface ResolveRootThemeInput {
  /** The parsed document's usable `theme`. */
  documentTheme: ParsedDocument["theme"];
  palette: PalettePreset | readonly string[] | undefined;
  /** The `printPalette` prop (m7.md 3.1): wins over the document and `palette` when `target` is "print". */
  printPalette?: PalettePreset | readonly string[] | undefined;
  colorScheme: ColorSchemeSetting | undefined;
  /** Default true. */
  allowDocumentTheme: boolean;
  target: Target;
}

export interface RootTheme {
  /** Validated `#rrggbb` colours; undefined = the v0.1 CSS-variable resolution. */
  palette: readonly string[] | undefined;
  /** The preset in use ("default" when nothing is chosen); undefined for a list of colours. */
  preset: PalettePreset | undefined;
  /** How many colours the series cycle over. */
  colorCount: number;
  /** "auto" is still "auto" here; `useColorScheme` turns it into light / dark on screen. */
  colorScheme: ColorSchemeSetting | undefined;
  /** `--ds-series-N` custom properties for the root `style`; only validated strings. */
  style: Readonly<Record<string, string>>;
  /** Invalid prop input (`palette_invalid`); the renderer reports them in an effect. */
  diagnostics: readonly RendererDiagnostic[];
}

export type ResolveRootTheme = (input: ResolveRootThemeInput) => RootTheme;

/** The scheme to write as `data-ds-scheme`: "auto" follows the OS; undefined = omit the attribute. */
export type UseColorScheme = (
  setting: ColorSchemeSetting | undefined,
) => "light" | "dark" | undefined;

/** `mergeMessages` (i18n/merge.ts, owned by T1): the locale's messages with the prop over them. */
export type MergeMessages = (
  base: Messages,
  overrides: Partial<Messages> | undefined,
) => { messages: Messages; diagnostics: readonly RendererDiagnostic[] };

export type UseBlockEnvironment = () => BlockEnvironment;

/**
 * Width of a block. Screen grids use 12 columns; the report flow (print, and report on
 * medium / wide screens) uses full or half width (design ch.9 table). On printed slides the span of
 * a nested block can be a fraction of a column (layout/span.ts).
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
 * When `async` is false the hook settles "success" after the first commit by itself; for a block with a dataset,
 * once its data is in or has failed ("error").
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
  /** The functions of `paging: "none"` datasets (rc.2), read like `urlHandler`. */
  rowsResolvers?: Record<string, RowsResolver> | undefined;
  /** Resolvers of `paging: "cursor"` datasets (v0.3), read through the renderer's `latest` ref. */
  cursorResolvers?: Record<string, CursorResolver>;
  // v0.5 (M5): prefetched rows and `url` datasets. The store does not read them yet.
  initialData?: InitialData | undefined;
  urlHandler?: ((request: UrlRequest) => Promise<UrlResult>) | undefined;
  allowedUrls?: readonly string[];
  /** The limits the rows of `url` datasets are cut to (m9.md 3.7); the defaults without it. */
  limits?: DistillLimits | undefined;
}

/** What the limits cut from the rows of a `url` dataset: rows left out, over-long cells blanked. */
export interface UrlCut {
  rows: boolean;
  values: boolean;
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
  /**
   * Every row up to `maxRows`, read as a `PrintDatasetState`, while the resolver is still asked
   * with `purpose` (slide tables on screen, m4.md 3.2). No effect when `purpose` is "print".
   */
  complete?: boolean;
  /** A slides table: with `complete`, the page size is `completePageSize(maxRows)`, not REF_PAGE_SIZE. */
  slides?: boolean;
  /**
   * A replica of a `repeat` (inline and url datasets): the rows whose `by` equals `value`, taken
   * before the filters and the `transform`.
   */
  replica?: { by: string; value: string | number | boolean };
  /**
   * The user part of the effective sort (what the table shows and `data.sort` reports):
   * sanitized `state.sort[id] ?? defaultSort ?? transform.sort`. See `ResolveEffectiveSort`.
   */
  sort: SortSpec[];
  /**
   * The group prefix (`groupBy.field`, checked against the dataset's columns). It is sorted
   * before `sort` and goes to a ref resolver's `sort` ahead of it, but is not part of `data.sort`.
   * Its direction is the user's when the user's first sort field is the group field. The store
   * (and the ref CSV export, so its rows come out in screen order) joins the two with
   * `joinEffectiveSort()`, which drops the duplicate field; absent / [] = no grouping.
   */
  sortPrefix?: SortSpec[];
  /** `paging: "cursor"` ref dataset: read with `cursorResolvers[sourceKey]`, not page numbers. */
  cursor?: boolean;
  /** The block's `transform` (inline datasets only; a ref / url block ignores it). */
  transform?: Transform;
  /** Filters bound to this dataset that have a value; [] when none. Part of the cache key. */
  filters: ResolvedFilter[];
  setSort(sort: SortSpec[]): void;
}

export type UseDataset = (request: DataRequest | undefined) => DatasetState | undefined;

export { filtersKey } from "@8sk-tty/distill-schema/internal";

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
    /** The block is a replica of a `repeat`: only its rows (see `DataRequest.replica`). */
    replica?: DataRequest["replica"];
    sort?: SortSpec[];
    filters?: ResolvedFilter[];
    signal?: AbortSignal;
    /** Called when the failure that is about to reject has just been reported (see above). */
    onReported?: () => void;
  },
) => Promise<{ rows: readonly Row[]; total: number; truncated: boolean }>;

/** The two parts of a table's sort. The rows are ordered by `prefix` first, then `user`. */
export interface EffectiveSort {
  /**
   * `groupBy.field` + `dir` (default asc), only when the field is a column of the dataset. When
   * the first field of `user` is the group field, the direction is that of `user`.
   */
  prefix: SortSpec[];
  /** `sanitizeTableSort(displayed, stateSort ?? defaultSort ?? transform.sort ?? [])`. */
  user: SortSpec[];
}

/**
 * R4: the one place that computes a table's sort, from the block alone (+ its dataset's columns
 * and kind). `displayed` follows the schema parser's rule for a table's columns: the base is a
 * non-empty `transform.pick`, else all column keys; `props.columns` keys outside the base are
 * dropped; if nothing is left of `props.columns`, `displayed` is the base. The user part is
 * sanitized against it, so a sort on a column that `pick` hides is dropped (state, `defaultSort`
 * and `transform.sort` alike). The transform's `pick` and `sort` count for an inline dataset only
 * (ref / url blocks ignore `transform`; the sort is the last fallback). A url dataset declares no
 * columns, so its `props.columns` is taken as given. This function only decides the sort and the
 * displayed columns: the data layer applies `transform` (filter, sort, limit, pick) to an inline
 * dataset's rows itself, after the filters, and its `pick` is the default columns. The group
 * prefix is checked against the dataset's columns (the group column may be hidden). A non-table
 * block gets an empty result. `datasetType` omitted is treated like "inline".
 */
export type ResolveEffectiveSort = (
  block: OkBlockNode["block"],
  columns: readonly { key: string }[],
  stateSort: readonly SortSpec[] | undefined,
  datasetType?: "inline" | "ref" | "url",
) => EffectiveSort;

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

/** UI strings shipped in ja and en (design ch.10). Defined in `i18n/messages-type.ts`. */
export type { Messages } from "../i18n/messages-type.ts";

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
  /** On the root: "light" | "dark" when the colour scheme is set (omitted = the host decides). Print is always "light". */
  scheme: "data-ds-scheme",
  /** On the root: "comfortable" | "compact". Print is always "comfortable". */
  density: "data-ds-density",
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
