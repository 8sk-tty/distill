/**
 * Pure decisions of the chart block (no React, no DOM except the structural `isPainted` probe),
 * so every rule can be tested with `bun test`.
 */
import type { Column, ColumnType, Format, Row } from "@8sk-tty/distill-schema";
import type { DocumentSize } from "@8sk-tty/distill-schema/internal";
import type { SpanWidth } from "../../internal/contracts.ts";
import { PRINT_CHART, CONTENT_WIDTH_PX, HALF_WIDTH_PX } from "../../internal/geometry.ts";
import type { DatasetState, Mode, SettleStatus, Target, Tier } from "../../types.ts";
import { rechartsSupports, type RECHARTS_CHART_TYPES } from "./registry.ts";

// ---------------------------------------------------------------------------
// Size limits (m9.md 3.4)
// ---------------------------------------------------------------------------

/** A chart of more points than this has no entrance animation. */
export const ANIMATED_POINTS_MAX = 1000;
/** Nor has any chart of a document with more charts, or more chart points in all, than these. */
export const ANIMATED_CHARTS_MAX = 20;
export const ANIMATED_TOTAL_POINTS_MAX = 1500;

/** The most points a chart may have to animate in a document (m10-rc8.md 3); -1: none animates. */
export interface AnimatedPoints {
  /** A chart whose rows are in the document. */
  known: number;
  /**
   * A chart whose rows are fetched: its share of what the other charts leave of the total. Compared
   * with the rows as received, so a reader's filter does not switch the animation.
   */
  fetched: number;
}

/** A chart drawn outside a renderer. */
export const ANIMATED_ALONE: AnimatedPoints = {
  known: ANIMATED_POINTS_MAX,
  fetched: ANIMATED_POINTS_MAX,
};
const NO_CHART: AnimatedPoints = { known: -1, fetched: -1 };

/** From what the document draws: the replicas of a repeat count, though they never animate. */
export function animatedPoints({ charts, points, unknownCharts }: DocumentSize): AnimatedPoints {
  const left = ANIMATED_TOTAL_POINTS_MAX - points;
  if (charts > ANIMATED_CHARTS_MAX || left < 0) return NO_CHART;
  return {
    known: ANIMATED_POINTS_MAX,
    fetched: Math.min(ANIMATED_POINTS_MAX, left / Math.max(1, unknownCharts)),
  };
}

// ---------------------------------------------------------------------------
// Ticks
// ---------------------------------------------------------------------------

/**
 * Indices of the ticks to keep: first and last always (when `maxVisible >= 2`), evenly spaced,
 * never more than `maxVisible`. `maxVisible` 0 (or less) keeps none; 1 keeps the first only.
 */
export function thinTicks(count: number, maxVisible: number): number[] {
  if (!Number.isFinite(count) || !Number.isFinite(maxVisible)) return [];
  const n = Math.floor(count);
  const max = Math.floor(maxVisible);
  if (n <= 0 || max <= 0) return [];
  if (max === 1) return [0];
  if (n <= max) return Array.from({ length: n }, (_, i) => i);
  // n > max >= 2: consecutive steps are (n - 1) / (max - 1) > 1, so the rounded indices stay distinct.
  return Array.from({ length: max }, (_, i) => Math.round((i * (n - 1)) / (max - 1)));
}

export function thinValues<T>(values: readonly T[], maxVisible: number): T[] {
  return thinTicks(values.length, maxVisible).map((i) => values[i] as T);
}

/**
 * The x values a tick can be placed on: null / undefined / "" are dropped and repeats are
 * removed (first occurrence wins), so thinning by index can never produce an empty or duplicate tick.
 */
export function uniqueTickValues<T>(values: readonly (T | null | undefined)[]): T[] {
  const seen = new Set<T>();
  const out: T[] = [];
  for (const v of values) {
    if (v === null || v === undefined || (v as unknown) === "" || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
  }
  return out;
}

/** A number for an x value on a number column, or undefined when it is not a finite number. */
export function toFiniteNumber(v: unknown): number | undefined {
  const n =
    typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : Number.NaN;
  return Number.isFinite(n) ? n : undefined;
}

/** Narrow screens keep a handful of x labels; wider ones let Recharts decide. */
export function maxVisibleTicks(tier: Tier): number | undefined {
  return tier === "narrow" ? 4 : undefined;
}

// ---------------------------------------------------------------------------
// Sizes and placement
// ---------------------------------------------------------------------------

/**
 * Print size key from the width the container gives the block. The print tree normally uses
 * the report flow (`{ kind: "flow" }`). A 12-column grid width (print of a dashboard tree) is
 * mapped with a fallback: up to 6 columns is "half", wider is "full".
 */
export function printSizeKey(width: SpanWidth): "full" | "half" {
  if (width.kind === "flow") return width.width;
  return width.span <= 6 ? "half" : "full";
}

export function printChartSize(width: SpanWidth): { width: number; height: number } {
  return PRINT_CHART[printSizeKey(width)];
}

/** The widest gap between blocks that share a row (a horizontal stack with `gap: "lg"`). */
const SLIDE_ROW_GAP = 24;

/**
 * The print size of a chart on a slide. Slides print on the 12-column grid, so a chart takes the
 * width of its span, which can be a fraction (pixels rounded down, so charts that share a row never
 * overlap); a size the slide scope gives wins.
 */
export function slidesPrintChartSize(
  width: SpanWidth,
  slide: { width?: number; height?: number } | undefined,
): { width: number; height: number } {
  const spanWidth =
    width.kind === "grid"
      ? Math.max(
          1,
          Math.floor((width.span * (CONTENT_WIDTH_PX + SLIDE_ROW_GAP)) / 12 - SLIDE_ROW_GAP),
        )
      : printChartSize(width).width;
  const w = slide?.width ?? spanWidth;
  const size = w <= HALF_WIDTH_PX ? PRINT_CHART.half : PRINT_CHART.full;
  return { width: w, height: slide?.height ?? size.height };
}

/** Distance from a y tick label to the plot: Recharts' default `tickSize` + `tickMargin`. */
const Y_TICK_GAP = 8;

/**
 * The y-axis width of a chart that is painted smaller than it is laid out (a CSS `zoom` above it),
 * or undefined when the automatic width is right. Recharts' `width="auto"` measures the labels on
 * screen but applies the result in SVG units, so a zoomed-out chart cuts them off. `layout` is a
 * label's width in SVG units, `painted` its width on screen.
 */
export function zoomedAxisWidth(
  labels: readonly { layout: number; painted: number }[],
): number | undefined {
  let widest = { layout: 0, painted: 0 };
  for (const label of labels) if (label.layout > widest.layout) widest = label;
  if (widest.layout === 0 || widest.painted / widest.layout >= 0.99) return undefined;
  return Math.ceil(widest.layout + Y_TICK_GAP);
}

/** What is read from a y tick label's SVG `<text>`. */
type TickText = {
  getBBox?: () => { width: number };
  getBoundingClientRect: () => { width: number };
};

/**
 * `zoomedAxisWidth` of the rendered tick labels, or undefined (the automatic width) when they cannot
 * be measured: some browsers (older Firefox) throw from `getBBox()` on SVG text that is not rendered.
 */
export function measureZoomedAxisWidth(ticks: ArrayLike<TickText>): number | undefined {
  try {
    return zoomedAxisWidth(
      Array.from(ticks, (tick) => ({
        layout: tick.getBBox?.().width ?? 0,
        painted: tick.getBoundingClientRect().width,
      })),
    );
  } catch {
    return undefined;
  }
}

/** The class on every tick label of one Y axis: the measured labels are told apart by axis, not by position. */
export const yAxisClass = (id: string): string => `distill-chart-y-${id}`;

/**
 * One zoomed-out width per Y axis (`zoomedAxisWidth` of that axis' own tick labels). A two-axis chart has labels of
 * different widths on each side, so each axis is sized by its own widest label. An axis that needs no correction
 * (not zoomed, no labels, not measurable) has no entry and stays automatic.
 */
export function measureZoomedAxisWidths(
  plot: { querySelectorAll: (selector: string) => ArrayLike<TickText> },
  ids: readonly string[],
): Record<string, number> {
  const widths: Record<string, number> = {};
  for (const id of ids) {
    const width = measureZoomedAxisWidth(
      plot.querySelectorAll(`.recharts-yAxis-tick-labels text.${yAxisClass(id)}`),
    );
    if (width !== undefined) widths[id] = width;
  }
  return widths;
}

/**
 * The natural height of the chart on screen (its width follows the frame). The plot uses it as a `minHeight`, so it
 * never collapses to 0 but can grow when the cell is stretched taller (see `plot-box.tsx`).
 */
export function screenChartHeight(tier: Tier): number {
  switch (tier) {
    case "narrow":
      return 240;
    case "medium":
      return 280;
    default:
      return 300;
  }
}

/** Where `legend` says; "auto": below the plot on narrow screens, above it otherwise. */
export function legendPlacement(
  tier: Tier,
  legend: "auto" | "top" | "bottom" = "auto",
): "top" | "bottom" {
  if (legend !== "auto") return legend;
  return tier === "narrow" ? "bottom" : "top";
}

// ---------------------------------------------------------------------------
// Colours, motion, labels
// ---------------------------------------------------------------------------

/** Colours of the default preset (m3.md 3.1). A document palette has 1 to 12 colours. */
export const DEFAULT_SERIES_COLOR_COUNT = 8;

/**
 * `var(--ds-series-1)` …, cycling by series index (by slice index for pie / donut) over `count` colours:
 * the document palette's length, else the default preset's 8.
 */
export function seriesColor(index: number, count: number = DEFAULT_SERIES_COLOR_COUNT): string {
  const i = Math.max(0, Math.floor(index));
  const n = Math.max(1, Math.floor(count));
  return `var(--ds-series-${(i % n) + 1})`;
}

/** The number of colours the series cycle over, from the environment's palette. */
export function seriesColorCount(palette: readonly string[] | undefined): number {
  return palette !== undefined && palette.length > 0 ? palette.length : DEFAULT_SERIES_COLOR_COUNT;
}

/** Animation only on a dashboard on screen, and only when the user did not ask for less motion. */
export function shouldAnimate(input: {
  mode: Mode;
  target: Target;
  reducedMotion: boolean;
}): boolean {
  return input.mode === "dashboard" && input.target === "screen" && !input.reducedMotion;
}

export type XFormatterKind = "date" | "datetime" | "number" | "text";

export function xFormatterKind(type: ColumnType | undefined): XFormatterKind {
  return type === "date" || type === "datetime" || type === "number" ? type : "text";
}

export function seriesLabel(
  series: { field: string; label?: string | undefined },
  columns: readonly Column[],
): string {
  return series.label ?? columns.find((c) => c.key === series.field)?.label ?? series.field;
}

// ---------------------------------------------------------------------------
// View decision (what is on screen and how the block settles)
// ---------------------------------------------------------------------------

export type ChartView =
  | { view: "chart"; settle: undefined }
  | { view: "loading"; settle: undefined }
  /** A Ctrl+P snapshot taken before the rows, or the code that draws them, arrived: a note stands for the figure. */
  | { view: "not-loaded"; settle: "success" }
  | { view: "empty"; settle: "empty" }
  /** Every series / slice is switched off in the legend: the figure is replaced by a message, the legend stays. */
  | { view: "all-hidden"; settle: "success" }
  /** More points than `maxPointsPerChart` (m9.md 3.4): a note stands for the figure, ready at once. */
  | { view: "too-many-points"; settle: "success" }
  | { view: "error"; reason: "unsupported" | "data"; settle: "error" };

/**
 * `settle` is set when the status is known without painting. A chart settles "success" only after
 * it painted (see `isPainted`); loading never settles (the readiness timeout is the backstop), except
 * in a print that cannot wait (a print state with `complete: false`): no rows can arrive there.
 */
export function decideChartView(input: {
  chartType: string;
  /** Some adapter draws this type (registry.ts). Left out: the built-in adapter is the only one. */
  supported?: boolean;
  data: DatasetState | undefined;
  allHidden?: boolean;
  /** Pie / donut: no row can become a slice (all null / 0 / negative / not a number). Nothing was switched off, so it is empty. */
  nothingToDraw?: boolean;
  /** Rows after filters x series is over `maxPointsPerChart`. */
  tooManyPoints?: boolean;
  /** A print that cannot wait, before the code that draws this chart is read. */
  drawingNotLoaded?: boolean;
}): ChartView {
  const { chartType, data } = input;
  if (!(input.supported ?? rechartsSupports(chartType)))
    return { view: "error", reason: "unsupported", settle: "error" };
  if (data === undefined) return { view: "loading", settle: undefined };
  // The parser rejects chart on paged ref datasets; if one arrives anyway it cannot be drawn.
  if (data.kind === "ref") return { view: "error", reason: "data", settle: "error" };
  if (data.status === "error") return { view: "error", reason: "data", settle: "error" };
  if (data.status === "loading")
    return data.kind === "print" && !data.complete
      ? { view: "not-loaded", settle: "success" }
      : { view: "loading", settle: undefined };
  if (data.status === "empty" || data.rows.length === 0) return { view: "empty", settle: "empty" };
  if (input.nothingToDraw === true) return { view: "empty", settle: "empty" };
  // Nothing is painted, so there is nothing to wait for.
  if (input.allHidden === true) return { view: "all-hidden", settle: "success" };
  if (input.tooManyPoints === true) return { view: "too-many-points", settle: "success" };
  if (input.drawingNotLoaded === true) return { view: "not-loaded", settle: "success" };
  return { view: "chart", settle: undefined };
}

export type { SettleStatus };

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

/** Key of the category value in the chart rows (kept apart from series keys). */
export const X_KEY = "__x";

export type ChartRow = Record<string, string | number | boolean | null>;

/**
 * The places of the rows on the category axis, as Recharts lays it out: a row with a null category has none.
 * With a repeated category the axis goes by row instead, so every row, a null one too, has its own place.
 * `values` is what the axis scale takes for each row, `positions` the row's place among the `count` places.
 */
export function categoryPlaces<T>(categories: readonly T[]) {
  const named = categories.filter((at) => at !== null && at !== undefined);
  const places = new Map<T, number>(named.map((at, i) => [at, i]));
  const byRow = places.size < named.length;
  const positions = categories.map((at, i) => (byRow ? i : (places.get(at) ?? -1)));
  const values = categories.map((at, i) => (byRow ? i : at));
  return { count: byRow ? categories.length : named.length, positions, values };
}

/** Series values must be finite numbers; anything else becomes a gap (`null`). Never sorts or slices. */
export function toChartRows(
  rows: readonly Row[],
  x: string,
  fields: readonly string[],
): ChartRow[] {
  return rows.map((row) => {
    const out: ChartRow = { [X_KEY]: row[x] ?? null };
    for (const field of fields) {
      const v = row[field];
      out[field] = typeof v === "number" && Number.isFinite(v) ? v : null;
    }
    return out;
  });
}

/** Key of the cumulative value of a stacked line series (the series' own value stays under its field). */
export const STACK_PREFIX = "__stack:";
export const stackDataKey = (field: string): string => STACK_PREFIX + field;

/**
 * Stacked line charts: adds, per series, the running total over the series up to and including it
 * (in series order) under `stackDataKey(field)`. A null stays a gap (its cumulative is null) and
 * does not contribute to the series above it. The own values are left untouched so the tooltip can
 * show them. Returns new rows; the input is not changed.
 */
export function withLineStack(rows: readonly ChartRow[], fields: readonly string[]): ChartRow[] {
  return rows.map((row) => {
    const out: ChartRow = { ...row };
    let total = 0;
    for (const field of fields) {
      const v = row[field];
      if (typeof v === "number") {
        total += v;
        out[stackDataKey(field)] = total;
      } else {
        out[stackDataKey(field)] = null;
      }
    }
    return out;
  });
}

/**
 * `withLineStack` once per group of line series that stack together (one group per axis, see `planSeries`): the groups
 * do not add up to each other. Returns new rows.
 */
export function withLineStacks(
  rows: readonly ChartRow[],
  groups: readonly (readonly string[])[],
): ChartRow[] {
  return groups.reduce<ChartRow[]>((acc, fields) => withLineStack(acc, fields), [...rows]);
}

// ---------------------------------------------------------------------------
// Quiet detection
// ---------------------------------------------------------------------------

/** Recharts elements that move with the pointer / focus (tooltip box, cursor, active dot / bar). */
export const INTERACTION_SELECTOR =
  ".recharts-tooltip-wrapper, .recharts-tooltip-cursor, .recharts-active-dot, .recharts-active-bar";

type MutationNode = object;

/** True when a DOM mutation only reflects the pointer (tooltip / cursor), which must not restart the quiet timer. */
export function isInteractionMutation(record: {
  target: MutationNode;
  addedNodes?: ArrayLike<MutationNode>;
  removedNodes?: ArrayLike<MutationNode>;
}): boolean {
  const inside = (n: MutationNode) => {
    // Tooltip text changes arrive as characterData mutations on a Text node, which has no closest().
    const node = n as { nodeType?: number; parentElement?: MutationNode | null };
    const el = (node.nodeType === 3 ? node.parentElement : n) as
      | { closest?: (selector: string) => unknown }
      | null
      | undefined;
    return !!el && typeof el.closest === "function" && el.closest(INTERACTION_SELECTOR) !== null;
  };
  const nodes = [...Array.from(record.addedNodes ?? []), ...Array.from(record.removedNodes ?? [])];
  // A target inside the tooltip / cursor, or a change that only adds / removes such an element.
  if (inside(record.target)) return true;
  return nodes.length > 0 && nodes.every(inside);
}

// ---------------------------------------------------------------------------
// Paint probe
// ---------------------------------------------------------------------------

/** What `isPainted` looks for: a plain chart type, or `composed` (bar, line and area series together, m3.md 3.10). */
export type PaintedChartType = (typeof RECHARTS_CHART_TYPES)[number] | "composed";

const GROUP_SELECTOR: Record<PaintedChartType, string> = {
  composed: "g.recharts-bar, g.recharts-line, g.recharts-area",
  bar: "g.recharts-bar",
  line: "g.recharts-line",
  area: "g.recharts-area",
  pie: "g.recharts-pie",
  donut: "g.recharts-pie",
  heatmap: "g.recharts-scatter",
  funnel: "g.recharts-trapezoids",
  waterfall: "g.recharts-bar",
  scatter: "g.recharts-scatter",
};
// Recharts draws no curve and no area over a single row, only the dots.
const LINE_SHAPES = ".recharts-line-curve, .recharts-line-dots";
const AREA_SHAPES = ".recharts-area-area, .recharts-area-dots";
const SHAPE_SELECTOR: Record<PaintedChartType, string> = {
  composed: `.recharts-bar-rectangle, ${LINE_SHAPES}, ${AREA_SHAPES}`,
  bar: ".recharts-bar-rectangle",
  line: LINE_SHAPES,
  area: AREA_SHAPES,
  pie: ".recharts-pie-sector",
  donut: ".recharts-pie-sector",
  heatmap: ".recharts-scatter-symbol",
  funnel: ".recharts-funnel-trapezoid",
  waterfall: ".recharts-bar-rectangle",
  scatter: ".recharts-scatter-symbol",
};

export interface PaintProbeSurface {
  getBoundingClientRect(): { width: number };
  querySelectorAll(selector: string): { length: number };
}

/**
 * True once the chart is in the DOM: an SVG surface wider than 0, one series group per series,
 * and (when the data has points) at least one drawn shape. Groups, not shapes, are required per
 * series because all-null data draws no geometry.
 */
export function isPainted(
  root: { querySelector(selector: string): PaintProbeSurface | null },
  chartType: PaintedChartType,
  seriesCount: number,
  expectShapes: boolean,
): boolean {
  const svg = root.querySelector("svg.recharts-surface");
  if (!svg || !(svg.getBoundingClientRect().width > 0)) return false;
  if (svg.querySelectorAll(GROUP_SELECTOR[chartType]).length < seriesCount) return false;
  return !expectShapes || svg.querySelectorAll(SHAPE_SELECTOR[chartType]).length > 0;
}

// ---------------------------------------------------------------------------
// Props and presentation constants shared by the plot modules
// ---------------------------------------------------------------------------

/** Length of the dashboard animation. */
export const ANIMATION_MS = 300;

// Theme tokens (theme.css): axis text, grid lines and tooltip cursor. SVG props take the variable string.
export const MUTED = "var(--ds-muted-fg)";
export const GRID = "var(--ds-border)";
export const CURSOR_FILL = "var(--ds-muted)";
export const TICK = { fill: MUTED, fontSize: 12 } as const;

export interface ChartProps {
  chartType: string;
  x: string;
  series: {
    field: string;
    label?: string | undefined;
    format?: Format | undefined;
    /** Combination chart: the series' own kind (default: the chartType). */
    type?: "bar" | "line" | "area" | undefined;
    /** Two axes: which one the series is read on (default primary). */
    axis?: "primary" | "secondary" | undefined;
  }[];
  stacked: boolean;
  /** Per-axis options. Only an axis a drawn series uses is drawn at all. */
  axes: { primary?: AxisOptions | undefined; secondary?: AxisOptions | undefined };
  referenceLines: ReferenceLineProp[];
  annotations: AnnotationProp[];
  /** pie / donut: the column that holds the percent of each slice (never computed here). */
  percentField: string | undefined;
  /** donut: a number the document puts in the middle; `value: null` (the schema allows it) shows the missing-value mark. */
  centerValue:
    | { value: number | null; label?: string | undefined; format?: Format | undefined }
    | undefined;
  /** Replaces the automatic alt text. */
  alt: string | undefined;
}

export interface AxisOptions {
  label?: string | undefined;
  format?: Format | undefined;
  min?: number | undefined;
  max?: number | undefined;
}

export interface ReferenceLineProp {
  axis: "x" | "primary" | "secondary";
  value: number | string;
  label?: string | undefined;
  tone: "neutral" | "positive" | "negative" | "warning";
}

export interface AnnotationProp {
  x: string | number;
  series?: string | undefined;
  text: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

const finite = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;

function readAxisOptions(raw: unknown): AxisOptions | undefined {
  if (!isRecord(raw)) return undefined;
  return {
    label: typeof raw.label === "string" ? raw.label : undefined,
    format: isRecord(raw.format) ? (raw.format as Format) : undefined,
    min: finite(raw.min),
    max: finite(raw.max),
  };
}

function readReferenceLines(raw: unknown): ReferenceLineProp[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r): ReferenceLineProp[] => {
    if (!isRecord(r)) return [];
    const v = r.value;
    if (!(typeof v === "string" || (typeof v === "number" && Number.isFinite(v)))) return [];
    const axis = r.axis === "x" || r.axis === "secondary" ? r.axis : "primary";
    const tone =
      r.tone === "positive" || r.tone === "negative" || r.tone === "warning" ? r.tone : "neutral";
    return [{ axis, value: v, label: typeof r.label === "string" ? r.label : undefined, tone }];
  });
}

function readAnnotations(raw: unknown): AnnotationProp[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((a): AnnotationProp[] => {
    if (!isRecord(a) || typeof a.text !== "string") return [];
    if (typeof a.x !== "string" && typeof a.x !== "number") return [];
    return [{ x: a.x, series: typeof a.series === "string" ? a.series : undefined, text: a.text }];
  });
}

/** The types whose plot has grid lines of its own; a scatter does too, and draws both when `grid` is omitted. */
const GRID_DEFAULT_HORIZONTAL = new Set(["line", "bar", "area", "waterfall"]);

export interface ChartDisplayOptions {
  dataLabels: boolean;
  legend: "auto" | "top" | "bottom" | "none";
  /** Undefined: nothing written on a scatter (its own two directions), or a type without grid lines. */
  grid: "horizontal" | "both" | "none" | undefined;
}

/** `dataLabels` / `legend` / `grid` as an adapter gets them (docs/design/v1/m7.md 3.2). */
export function resolveDisplayOptions(raw: unknown, chartType: string): ChartDisplayOptions {
  const p = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const written = p.grid === "horizontal" || p.grid === "both" || p.grid === "none";
  const grid = written ? (p.grid as ChartDisplayOptions["grid"]) : undefined;
  return {
    dataLabels: p.dataLabels === true,
    legend: p.legend === "top" || p.legend === "bottom" || p.legend === "none" ? p.legend : "auto",
    grid: GRID_DEFAULT_HORIZONTAL.has(chartType)
      ? (grid ?? "horizontal")
      : chartType === "scatter"
        ? grid
        : undefined,
  };
}

/** `block.props` is validated by the schema parser; stay defensive because the type here is `unknown`. */
export function readChartProps(raw: unknown): ChartProps {
  const p = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  return {
    chartType: typeof p.chartType === "string" ? p.chartType : "",
    x: typeof p.x === "string" ? p.x : "",
    series: Array.isArray(p.series) ? (p.series as ChartProps["series"]) : [],
    stacked: p.stacked === true,
    axes: isRecord(p.axes)
      ? { primary: readAxisOptions(p.axes.primary), secondary: readAxisOptions(p.axes.secondary) }
      : {},
    referenceLines: readReferenceLines(p.referenceLines),
    annotations: readAnnotations(p.annotations),
    percentField: typeof p.percentField === "string" ? p.percentField : undefined,
    centerValue: readCenterValue(p.centerValue),
    alt: typeof p.alt === "string" ? p.alt : undefined,
  };
}

function readCenterValue(raw: unknown): ChartProps["centerValue"] {
  if (typeof raw !== "object" || raw === null) return undefined;
  const c = raw as Record<string, unknown>;
  // `value: number | null` (null = the batch could not compute it): the label and the missing-value mark still show.
  // A value that is neither (absent, a string) is not a centre value at all.
  if (c.value !== null && typeof c.value !== "number") return undefined;
  return {
    value: typeof c.value === "number" && Number.isFinite(c.value) ? c.value : null,
    label: typeof c.label === "string" ? c.label : undefined,
    format: typeof c.format === "object" && c.format !== null ? (c.format as Format) : undefined,
  };
}
