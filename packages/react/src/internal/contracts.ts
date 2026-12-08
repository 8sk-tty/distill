/**
 * Internal contracts between the parts of the renderer (stage 0 of M1, assumption A1).
 * Stage 1 workers implement these; changing a signature here needs the orchestrator.
 *
 *   renderer (T1.1) ──provides──▶ RenderContext, BlockFrame
 *   layout + containers (T1.2) ──implement──▶ ResolveSpan, PairForReport, ContainerComponentProps
 *   readiness (T1.3) ──implements──▶ ReadinessController, useBlockSettle
 *   data (T1.4) ──implements──▶ DataStore, useDataset
 *   i18n (T1.5) ──implements──▶ CreateFormatters, messages
 *   blocks (T1.6–T1.9) ──receive──▶ BlockComponentProps (public type) only
 *   ui (T1.11) ──implements──▶ the *Props below
 */
import type { BlockNode, DatasetEntry, Diagnostic, Layout, Meta, OkBlockNode, ParsedDocument } from "@8sk-tty/distill-schema";
import type { ComponentType, ReactNode, RefObject } from "react";
import type {
  BlockComponentProps,
  BlockDefinition,
  DatasetState,
  DistillErrorEvent,
  DistillState,
  Formatters,
  Mode,
  ReadyInfo,
  RendererDiagnostic,
  Resolver,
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
export type FallbackKind = "invalid" | "unsupported" | "missing-resolver" | "data-error" | "render-error";

// ---------------------------------------------------------------------------
// Containers + layout (T1.2)
// ---------------------------------------------------------------------------

export interface ContainerComponentProps<P = unknown> extends BlockComponentProps<P> {
  childNodes: readonly BlockNode[];
  /** Renders a child through its BlockFrame. */
  renderChild(node: BlockNode): ReactNode;
}

/**
 * Width of a block. Screen grids use 12 columns; the report flow (print, and report on
 * medium / wide screens) uses full or half width (design ch.9 table).
 */
export type SpanWidth = { kind: "grid"; span: number } | { kind: "flow"; width: "full" | "half" };

/**
 * Precedence (ADR 0002): narrow / medium overrides > mode overrides (dashboard / report) >
 * base colSpan. In v0.1 the narrow / medium overrides are accepted but not applied.
 */
export type ResolveSpan = (layout: Layout | undefined, mode: EffectiveMode, tier: Tier) => SpanWidth;

/** Report flow: half-width blocks pair up front to back; an odd one stays half width, left. */
export type PairForReport = <T>(items: readonly { item: T; width: "full" | "half" }[]) => (readonly [T] | readonly [T, T])[];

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
 */
export type UseBlockSettle = (key: string, async: boolean) => (status: SettleStatus) => void;

// ---------------------------------------------------------------------------
// Data (T1.4)
// ---------------------------------------------------------------------------

/**
 * One store per renderer instance. It owns every resolver call, the page cache, cancellation
 * and staleness. Two blocks on the same ref dataset with the same sort share requests.
 *
 * Cache key of a page: (sourceKey, page, pageSize, sort, purpose). filters are always
 * undefined in v0.1. A request carries the generation of its (dataset, sort); a result whose
 * generation is not current is dropped. Changing the sort aborts in-flight requests and
 * starts again from the first page.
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
  setSort(sort: SortSpec[]): void;
}

export type UseDataset = (request: DataRequest | undefined) => DatasetState | undefined;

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
} as const;

export type { Diagnostic };
