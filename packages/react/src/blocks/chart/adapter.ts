// The chart adapter seam (docs/design/v1/m6.md 3.1): the Renderer (`index.tsx`) decides WHAT is drawn (data, series,
// colours, marks, size, formatting, the figure and its name) and an adapter draws it with one chart library. These
// types are public (`index.ts`) and frozen from 0.6.0: fields are only ever added
// (test/chart-adapter-types.typecheck.tsx). Every string an adapter is given comes from the document: it is untrusted
// and must be drawn as text, never as HTML.
import type { Cell, ColumnType, Format, Row } from "@8sk-tty/distill-schema";
import type { ComponentType } from "react";
import type { Mode, SettleStatus, Target, Tier } from "../../types.ts";

export interface ChartAdapter {
  /** Named in diagnostics. */
  name: string;
  /** The first adapter of `chartAdapters` that answers true draws the chart; with none, the built-in one. */
  supports(chartType: string): boolean;
  /**
   * Left out: every option and mark can be drawn. Asked by name, for example "annotations", for the type that is
   * drawn; false reports `chart_option_unsupported`, and the chart is still drawn.
   */
  supportsOption?(name: string, chartType: string): boolean;
  /**
   * The library cannot read CSS variables: the Renderer draws only once every `resolvedColor` is known, and shows the
   * fallback when one cannot be resolved. Set it on an adapter that draws on a canvas.
   */
  needsResolvedColor?: boolean;
  component: ComponentType<ChartAdapterProps>;
}

export interface ResolvedField {
  key: string;
  label: string;
  /** The column's type; undefined when the dataset has no such column. */
  type: ColumnType | undefined;
  /** The same function while the column, its `Format`, the locale and the document `meta` are the same. */
  format: (value: Cell) => string;
  /** The `Format` object behind `format` (a series' own, else the column's), for variants such as `signDisplay`. */
  formatSpec?: Format;
}

/** A cue besides colour (the colorblind and grayscale palettes). Every field is optional; `{}` without one. */
export interface ChartStyle {
  dash?: string;
  marker?: "circle" | "square" | "triangle" | "diamond" | "cross" | "none";
  /** The id of a pattern the Renderer draws. */
  patternId?: string;
}

export interface ChartColor {
  /** A CSS colour string, used as it is (`var(--ds-series-1)`). */
  color: string;
  /** sRGB `#rrggbb`, only for `needsResolvedColor` adapters (and heatmap's `fg`, `bg` and first series). */
  resolvedColor?: string;
}

export interface ResolvedSeries extends ResolvedField, ChartColor {
  hidden: boolean;
  style: ChartStyle;
}

export interface ChartThemeColors {
  fg: ChartColor;
  bg: ChartColor;
  mutedFg: ChartColor;
  border: ChartColor;
  card: ChartColor;
  cardFg: ChartColor;
  positive: ChartColor;
  negative: ChartColor;
}

/** One sector of a pie / donut; the legend (Renderer) and the drawing (adapter) use the same list. */
export interface ChartSlice extends ChartColor {
  key: string;
  label: string;
  value: number;
  valueText: string;
  percentText?: string | undefined;
  index: number;
  /** `rows[rowIndex]` is the row of this slice. */
  rowIndex: number;
  colorIndex: number;
  style: ChartStyle;
  hidden: boolean;
}

export type ReferenceTone = "neutral" | "positive" | "negative" | "warning";

/** The reference lines and annotations that are drawn, planned once by the Renderer. */
export interface ChartMarks {
  referenceLines: readonly (ChartColor & {
    index: number;
    axis: "x" | "primary" | "secondary";
    value: number | string;
    label?: string | undefined;
    tone: ReferenceTone;
  })[];
  annotations: readonly {
    n: number;
    index: number;
    x: string | number;
    series?: string | undefined;
    y?: number | undefined;
    axis: "primary" | "secondary";
    text: string;
  }[];
  /** A y axis that is drawn: x reference lines and annotations without a series hang on it. */
  anchorAxis: "primary" | "secondary";
  /** Draw only the number `n`; the Renderer lists the texts below the figure. */
  numbered: boolean;
  unmatched: readonly number[];
}

export interface AxisOptions {
  label?: string;
  min?: number;
  max?: number;
  format?: Format;
}

export type ChartOptions = {
  series?: { field: string; type?: "bar" | "line" | "area"; axis?: "primary" | "secondary" }[];
  axes?: { primary?: AxisOptions; secondary?: AxisOptions };
  /** Donut only. The adapter does not draw it. */
  centerValue?: { value: number | null; label?: string; format?: Format };
  /** Resolved: false when the document does not ask for value labels. */
  dataLabels?: boolean;
  /** Resolved (`auto` when not written). The Renderer draws the legend; an adapter has nothing to draw. */
  legend?: "auto" | "top" | "bottom" | "none";
  /**
   * Line, bar, area, waterfall: resolved, `horizontal` when not written. Scatter: left out when not written
   * (its own two directions). Pie, donut, funnel, heatmap: no grid lines, left out.
   */
  grid?: "horizontal" | "both" | "none";
} & Record<string, unknown>;

export interface ChartAdapterProps {
  blockId: string;
  chartType: string;
  x: ResolvedField;
  series: ResolvedSeries[];
  /** `y`, `size`, `pointLabel`, `conversion`, `cumulative`, `totalFlag`, `percentField`: only those written. */
  extra: Readonly<Record<string, ResolvedField>>;
  options: Readonly<ChartOptions>;
  marks: ChartMarks;
  /** Pie / donut only. */
  slices?: readonly ChartSlice[];
  colorCount: number;
  themeColors: ChartThemeColors;
  /** Waterfall only: the cue besides colour of each kind of bar. */
  toneStyles?: Readonly<Record<"increase" | "decrease" | "total", ChartStyle>>;
  stacked: boolean;
  rows: readonly Readonly<Row>[];
  axisFormat: Readonly<Partial<Record<"primary" | "secondary", Format>>>;
  formatNumber(value: number | null, format?: Format): string;
  /** CSS px of the drawing region; both above 0. */
  width: number;
  height: number;
  mode: Mode;
  target: Target;
  tier: Tier;
  animate: boolean;
  colorScheme: "light" | "dark";
  /** The cross-filter's chosen value, when there is exactly one. */
  selectedValue?: string;
  /** Every chosen value (a multi_select has several); the marks of other values are dimmed. */
  selectedValues?: readonly string[];
  /** The column the chosen values are compared with; left out: `x`. */
  selectedField?: string;
  /** The marks switch a filter on and off, so they have a pressed state. */
  toggles?: boolean;
  /** Given: the marks can be operated. `native` is the click or key, for the host's `onBlockClick`. */
  onMarkClick?(datum: {
    row: Readonly<Row>;
    field: string;
    native?: MouseEvent | KeyboardEvent | PointerEvent;
  }): void;
  /** One function per draw: call the one received when the draw started, at its end. */
  onSettled(status: SettleStatus): void;
  labels: { empty: string; noValue: string };
}
