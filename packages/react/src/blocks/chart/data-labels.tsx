// The value labels of `dataLabels` (docs/design/v1/m7.md 3.2): the row's own value in the series' format, never a
// running or a stack total. A label is decoration (`aria-hidden`): the values are read from the data table.
import type { ReactElement } from "react";
import { LabelList, type LabelListEntry, useYAxisScale } from "recharts";
import type { Tier } from "../../types.ts";
import type { ChartThemeColors } from "./adapter.ts";
import { shownWidth } from "./adapters/heatmap-logic.ts";
import type { AxisId } from "./plan.ts";
import { halo, type TextAnchor } from "./marks.tsx";

const FONT_SIZE = 11;
/** A stacked segment, a bar or a slice's rim under this many px has no room for its value. */
const MIN_ROOM = 14;
/** A narrow chart with more bars or points than this shows no values at all. */
const NARROW_MARKS = 12;
/** The plot's top margin with labels on: the value above the tallest mark stays inside the figure. */
export const LABEL_HEADROOM = 18;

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
  /** The chart's width: the text is kept between its sides. */
  width: number;
  colors: ChartThemeColors;
}) {
  const size = shownWidth(p.text, FONT_SIZE);
  const before = p.anchor === "start" ? 0 : p.anchor === "end" ? size : size / 2;
  return (
    <text
      x={Math.max(before, Math.min(p.x, p.width - size + before))}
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

/** The labels of one series of a cartesian or scatter plot, as a child of its Bar, Line, Area or Scatter. */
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
}): ReactElement {
  const scale = useYAxisScale(p.yAxisId);
  const valueOf = (row: unknown): number | undefined => {
    const value = (row as Record<string, unknown> | undefined)?.[p.field];
    return typeof value === "number" ? value : undefined;
  };
  /** The height of a value's own stacked segment, in px, upwards for a positive value. */
  const segment = (value: number): number => {
    const from = Number(scale?.(0));
    const to = Number(scale?.(value));
    return Number.isFinite(from - to) ? from - to : 0;
  };

  return (
    <LabelList
      valueAccessor={(entry: LabelListEntry) => {
        const value = valueOf(entry.payload);
        if (value === undefined) return undefined;
        if (p.stacked && Math.abs(segment(value)) < MIN_ROOM) return undefined;
        const box = (entry as { viewBox?: LabelBox }).viewBox;
        if (p.kind === "bar" && Math.abs(box?.width ?? MIN_ROOM) < MIN_ROOM) return undefined;
        return p.format(value);
      }}
      content={(props: LabelContent) => {
        const box = props.viewBox as LabelBox | undefined;
        if (typeof props.value !== "string" || box?.x === undefined || box.y === undefined) {
          return null;
        }
        const height = box.height ?? 0;
        let y: number;
        if (p.kind === "bar") {
          // a negative bar's height is negative: y is its end either way
          y = p.stacked ? box.y + height / 2 + 4 : height < 0 ? box.y + 12 : box.y - 4;
        } else if (p.kind === "area" && p.stacked) {
          const value = valueOf(p.rows[props.index ?? -1]) ?? 0;
          y = box.y + segment(value) / 2 + 4;
        } else {
          y = box.y - (p.kind === "scatter" ? 4 : 8);
        }
        return (
          <LabelText
            text={props.value}
            x={box.x + (box.width ?? box.upperWidth ?? 0) / 2}
            y={y}
            anchor="middle"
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
            width={width}
            colors={colors}
          />
        );
      }}
    />
  );
}
