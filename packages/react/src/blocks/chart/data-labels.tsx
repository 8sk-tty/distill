// The value labels of `dataLabels` (docs/design/v1/m7.md 3.2): the row's own value in the series' format, never a
// running or a stack total. A label is decoration (`aria-hidden`): the values are read from the data table.
// Cartesian and scatter labels stay inside the plot area, so they never cover the axes' text.
import type { ReactElement } from "react";
import {
  DefaultZIndexes,
  LabelList,
  type LabelListEntry,
  usePlotArea,
  useXAxisScale,
  useYAxisScale,
  ZIndexLayer,
} from "recharts";
import type { Tier } from "../../types.ts";
import type { ChartThemeColors } from "./adapter.ts";
import { shownWidth } from "./adapters/heatmap-logic.ts";
import { categoryPlaces, type ChartRow, X_KEY } from "./logic.ts";
import type { AxisId } from "./plan.ts";
import { halo, type TextAnchor } from "./marks.tsx";

const FONT_SIZE = 11;
/** A stacked segment, a bar or a slice's rim under this many px has no room for its value. */
const MIN_ROOM = 14;
/** A narrow chart with more bars or points than this shows no values at all. */
const NARROW_MARKS = 12;
/** The plot's top margin with labels on: the value above the tallest mark stays inside the figure. */
export const LABEL_HEADROOM = 18;
/** How far an annotation's text or badge is raised to clear the value label of its mark. */
export const LABEL_LIFT = 14;
/** The plot's top margin when a raised annotation may sit over the tallest mark. */
export const NOTE_LABEL_HEADROOM = LABEL_HEADROOM + 20;

/**
 * The key of a series element that writes labels. Recharts hides a `LabelList` while its series animates, and the
 * renderer may turn the animation off before it ends (a pie waits 400ms to start, long enough to look settled).
 * Recharts then never reports the end and the labels stay hidden, so the series is mounted again without animation.
 */
export const labelledKey = (key: string, labelled: boolean, animate: boolean): string =>
  labelled && !animate ? `${key}:still` : key;

export function showsDataLabels(dataLabels: unknown, tier: Tier, marks: number): boolean {
  return dataLabels === true && !(tier === "narrow" && marks > NARROW_MARKS);
}

/** What Recharts hands a label: a rectangle (cartesian; a point has no size) or a sector (pie). */
interface LabelBox {
  x?: number;
  y?: number;
  width?: number;
  upperWidth?: number;
  height?: number;
  cx?: number;
  cy?: number;
  outerRadius?: number;
  startAngle?: number;
  endAngle?: number;
}

interface LabelContent {
  value?: unknown;
  viewBox?: unknown;
  index?: number;
}

function LabelText(p: {
  text: string;
  x: number;
  y: number;
  anchor: TextAnchor;
  /** The text is kept between these x: the plot area's sides, or the chart's. */
  left: number;
  right: number;
  /** The chart's width, the bounds of a text wider than `left` to `right`. */
  width: number;
  colors: ChartThemeColors;
}) {
  const size = shownWidth(p.text, FONT_SIZE);
  const before = p.anchor === "start" ? 0 : p.anchor === "end" ? size : size / 2;
  const [left, right] = size <= p.right - p.left ? [p.left, p.right] : [0, p.width];
  return (
    <text
      x={Math.max(left + before, Math.min(p.x, right - size + before))}
      // the baseline: the text's box reaches about 11px above it
      y={Math.max(11, p.y)}
      textAnchor={p.anchor}
      fontSize={FONT_SIZE}
      fill={p.colors.fg.color}
      {...halo(p.colors)}
      pointerEvents="none"
      aria-hidden="true"
      data-distill-data-label=""
    >
      {p.text}
    </text>
  );
}

/** The part of a stacked segment inside the plot: an axis `min` / `max` cuts what lies past it. */
function visiblePart(
  from: number,
  to: number,
  plot: { y: number; height: number } | undefined,
): { top: number; height: number } {
  const top = Math.max(Math.min(from, to), plot?.y ?? -Infinity);
  const bottom = Math.min(Math.max(from, to), plot ? plot.y + plot.height : Infinity);
  return { top, height: bottom - top };
}

/**
 * The labels of one stacked area, placed by the axis scales, not by a `LabelList`: that skips a point past the axis
 * `max`, though much of the segment under the point may be seen.
 */
export function StackedAreaLabels(p: {
  field: string;
  /** The fields of the areas drawn under this one, which Recharts has added up below its segment. */
  below: readonly string[];
  rows: readonly ChartRow[];
  format(value: number): string;
  yAxisId: AxisId;
  width: number;
  colors: ChartThemeColors;
}): ReactElement | null {
  const plot = usePlotArea();
  const xScale = useXAxisScale();
  const yScale = useYAxisScale(p.yAxisId);
  if (plot === undefined || xScale === undefined || yScale === undefined) return null;
  const places = categoryPlaces(p.rows.map((row) => row[X_KEY]));
  return (
    <ZIndexLayer zIndex={DefaultZIndexes.label}>
      {p.rows.map((row, i) => {
        const value = row[p.field];
        if (typeof value !== "number" || places.positions[i]! < 0) return null;
        const base = p.below.reduce((sum, field) => sum + (Number(row[field]) || 0), 0);
        const x = Number(xScale(places.values[i] as string | number, { position: "middle" }));
        const part = visiblePart(Number(yScale(base)), Number(yScale(base + value)), plot);
        if (!Number.isFinite(x) || !(part.height >= MIN_ROOM)) return null;
        return (
          <LabelText
            key={i}
            text={p.format(value)}
            x={x}
            y={part.top + part.height / 2 + 4}
            anchor="middle"
            left={plot.x}
            right={plot.x + plot.width}
            width={p.width}
            colors={p.colors}
          />
        );
      })}
    </ZIndexLayer>
  );
}

/**
 * The labels of one series of a cartesian or scatter plot, as a child of its Bar, Line, Area or Scatter
 * (a stacked area: `StackedAreaLabels`).
 */
export function SeriesLabels(p: {
  kind: "bar" | "line" | "area" | "scatter";
  stacked: boolean;
  /** The key of the row's own value (the drawn value of a stacked series may be a running total). */
  field: string;
  rows: readonly object[];
  format(value: number): string;
  yAxisId: AxisId;
  width: number;
  colors: ChartThemeColors;
  /** A scatter point's reach upwards as a share of its box's half height (a triangle reaches further than a circle). */
  rise?: number;
}): ReactElement {
  const scale = useYAxisScale(p.yAxisId);
  const plot = usePlotArea();
  const valueOf = (row: unknown): number | undefined => {
    const value = (row as Record<string, unknown> | undefined)?.[p.field];
    return typeof value === "number" ? value : undefined;
  };
  /** The height in px that a stacked line's own value adds. */
  const segment = (value: number): number => {
    const height = Math.abs(Number(scale?.(0)) - Number(scale?.(value)));
    return Number.isFinite(height) ? height : 0;
  };

  /** The part of a stacked bar's segment that is seen. */
  const visible = (box: LabelBox) => {
    const from = box.y ?? 0;
    return visiblePart(from, from + (box.height ?? 0), plot);
  };

  return (
    <LabelList
      valueAccessor={(entry: LabelListEntry) => {
        const value = valueOf(entry.payload);
        if (value === undefined) return undefined;
        const box = (entry as { viewBox?: LabelBox }).viewBox;
        if (p.stacked) {
          // a stacked line has no segment to fill: its label is above the point, as a plain line's
          const room =
            p.kind === "line" || box === undefined ? segment(value) : visible(box).height;
          if (room < MIN_ROOM) return undefined;
        }
        if (p.kind === "bar" && Math.abs(box?.width ?? MIN_ROOM) < MIN_ROOM) return undefined;
        return p.format(value);
      }}
      content={(props: LabelContent) => {
        const box = props.viewBox as LabelBox | undefined;
        if (typeof props.value !== "string" || box?.x === undefined || box.y === undefined) {
          return null;
        }
        let y: number;
        if (p.stacked && p.kind !== "line") {
          const part = visible(box);
          y = part.top + part.height / 2 + 4;
        } else if (p.kind === "bar" && (box.height ?? 0) < 0) {
          // a negative bar's y is its end: below it, or inside the bar where that would reach the category names
          const bottom = plot ? plot.y + plot.height : Infinity;
          y = box.y + 15 <= bottom ? box.y + 12 : Math.min(box.y, bottom) - 4;
        } else if (p.kind === "scatter") {
          const half = (box.height ?? 0) / 2;
          y = box.y + half - half * (p.rise ?? 1) - 4;
        } else {
          // a bar past the axis `max` is seen up to the plot's top: its label goes there
          y = p.kind === "bar" ? Math.max(box.y, plot?.y ?? box.y) - 4 : box.y - 8;
        }
        return (
          <LabelText
            text={props.value}
            x={box.x + (box.width ?? box.upperWidth ?? 0) / 2}
            y={y}
            anchor="middle"
            left={plot?.x ?? 0}
            right={plot ? plot.x + plot.width : p.width}
            width={p.width}
            colors={p.colors}
          />
        );
      }}
    />
  );
}

/** The labels of a pie or donut: each value outside its slice. */
export function sliceLabels(width: number, colors: ChartThemeColors): ReactElement {
  return (
    <LabelList
      valueAccessor={(entry: LabelListEntry) =>
        (entry.payload as { valueText?: string } | undefined)?.valueText
      }
      content={(props: LabelContent) => {
        const box = props.viewBox as LabelBox | undefined;
        const { cx, cy, outerRadius, startAngle, endAngle } = box ?? {};
        if (
          typeof props.value !== "string" ||
          cx === undefined ||
          cy === undefined ||
          outerRadius === undefined ||
          startAngle === undefined ||
          endAngle === undefined
        ) {
          return null;
        }
        const radians = Math.PI / 180;
        if (Math.abs(endAngle - startAngle) * radians * outerRadius < MIN_ROOM) return null;
        // Recharts' angles run counterclockwise from the right
        const angle = -((startAngle + endAngle) / 2) * radians;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        return (
          <LabelText
            text={props.value}
            x={cx + (outerRadius + 6) * cos}
            y={cy + (outerRadius + 6) * sin + 4 + 4 * sin}
            anchor={cos > 0.3 ? "start" : cos < -0.3 ? "end" : "middle"}
            left={0}
            right={width}
            width={width}
            colors={colors}
          />
        );
      }}
    />
  );
}
