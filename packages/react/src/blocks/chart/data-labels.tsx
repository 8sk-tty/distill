// The value labels of `dataLabels` (docs/design/v1/m7.md 3.2): the row's own value in the series' format, never a
// running or a stack total. A label is decoration (`aria-hidden`): the values are read from the data table.
// Cartesian and scatter labels stay inside the plot area, so they never cover the axes' text. Where a cartesian or
// pie label goes and whether it is written is worked out for the whole chart at once (label-layout.ts); this file
// draws it there. Scatter labels are placed here, from the point's box.
import { type ReactElement } from "react";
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
import { chartTexts, type ChartTexts, type LayoutInput, type pieTexts } from "./label-layout.ts";
import { keptInside } from "./label-thinning.ts";
import type { ChartRow } from "./logic.ts";
import type { AxisId } from "./plan.ts";
import { halo, type TextAnchor } from "./marks.tsx";

const FONT_SIZE = 11;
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

/** The box of a scatter point, as Recharts hands it to a label. */
interface LabelBox {
  x?: number;
  y?: number;
  width?: number;
  upperWidth?: number;
  height?: number;
}

interface LabelContent {
  value?: unknown;
  viewBox?: unknown;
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
  return (
    <text
      x={keptInside(p.x, size, before, p.left, p.right, p.width)}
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

/** The texts of the drawn chart, for any component inside it; absent until the chart knows its scales. */
export type UseChartTexts = () => ChartTexts | undefined;

/**
 * One `UseChartTexts` per render of a chart: its callers share one layout, worked out again when the plot area or a
 * scale changes (a new size, hidden series or data).
 */
export function createChartTexts(input: LayoutInput): UseChartTexts {
  let seen: readonly unknown[] = [];
  let texts: ChartTexts | undefined;
  return function useChartTexts() {
    const plot = usePlotArea();
    const x = useXAxisScale();
    const primary = useYAxisScale("primary");
    const secondary = useYAxisScale("secondary");
    if (plot === undefined || x === undefined) return undefined;
    const now = [plot, x, primary, secondary];
    if (now.some((value, i) => value !== seen[i])) {
      seen = now;
      texts = chartTexts(input, {
        plot,
        x: (value, position) => Number(x(value as string | number, { position })),
        y: (axis) => {
          const scale = axis === "secondary" ? secondary : primary;
          return scale && ((value) => Number(scale(value)));
        },
      });
    }
    return texts;
  };
}

interface SeriesTexts {
  /** The series' place in the plan (`PlannedSeries.index`). */
  series: number;
  useTexts: UseChartTexts;
  /** The chart's width. */
  width: number;
  colors: ChartThemeColors;
}

/** A label at the place the layout gave it. */
function PlacedLabel(p: {
  label: { x: number; y: number; text: string };
  width: number;
  colors: ChartThemeColors;
}) {
  const plot = usePlotArea();
  return (
    <LabelText
      text={p.label.text}
      x={p.label.x}
      y={p.label.y}
      anchor="middle"
      left={plot?.x ?? 0}
      right={plot ? plot.x + plot.width : p.width}
      width={p.width}
      colors={p.colors}
    />
  );
}

/**
 * The labels of one stacked area, not by a `LabelList`: that skips a point past the axis `max`, though much of the
 * segment under the point may be seen.
 */
export function StackedAreaLabels(
  p: SeriesTexts & { rows: readonly ChartRow[] },
): ReactElement | null {
  const texts = p.useTexts();
  if (texts === undefined) return null;
  return (
    <ZIndexLayer zIndex={DefaultZIndexes.label}>
      {p.rows.map((_, i) => {
        const label = texts.values.get(`${p.series}:${i}`);
        return label && <PlacedLabel key={i} label={label} width={p.width} colors={p.colors} />;
      })}
    </ZIndexLayer>
  );
}

/**
 * The labels of one series of a cartesian plot, as a child of its Bar, Line or Area (a stacked area:
 * `StackedAreaLabels`).
 */
export function SeriesLabels(
  p: SeriesTexts & {
    /** The index of each row Recharts draws. */
    rowIndexOf: ReadonlyMap<unknown, number>;
  },
): ReactElement {
  const texts = p.useTexts();
  return (
    <LabelList
      valueAccessor={(entry: LabelListEntry) => {
        const key = `${p.series}:${p.rowIndexOf.get(entry.payload)}`;
        return texts?.values.has(key) ? key : undefined;
      }}
      content={(props: LabelContent) => {
        const label = texts?.values.get(String(props.value));
        return label ? <PlacedLabel label={label} width={p.width} colors={p.colors} /> : null;
      }}
    />
  );
}

/** The labels of a scatter series, as a child of its Scatter: above each point, none left out. */
export function ScatterLabels(p: {
  field: string;
  format(value: number): string;
  yAxisId: AxisId;
  width: number;
  colors: ChartThemeColors;
  /** The point's reach upwards as a share of its box's half height (a triangle reaches further than a circle). */
  rise: number;
}): ReactElement {
  const plot = usePlotArea();
  return (
    <LabelList
      valueAccessor={(entry: LabelListEntry) => {
        const value = (entry.payload as Record<string, unknown> | undefined)?.[p.field];
        return typeof value === "number" ? p.format(value) : undefined;
      }}
      content={(props: LabelContent) => {
        const box = props.viewBox as LabelBox | undefined;
        if (typeof props.value !== "string" || box?.x === undefined || box.y === undefined) {
          return null;
        }
        const half = (box.height ?? 0) / 2;
        return (
          <LabelText
            text={props.value}
            x={box.x + (box.width ?? box.upperWidth ?? 0) / 2}
            y={box.y + half - half * p.rise - 4}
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

/** The labels of a pie or donut, at the places of `pieTexts`. */
export function sliceLabels(
  texts: ReturnType<typeof pieTexts>,
  width: number,
  colors: ChartThemeColors,
): ReactElement {
  return (
    <LabelList
      valueAccessor={(entry: LabelListEntry) =>
        (entry.payload as { key?: string } | undefined)?.key
      }
      content={(props: LabelContent) => {
        const label = texts.get(String(props.value));
        if (label === undefined) return null;
        return (
          <LabelText
            text={label.text}
            x={label.x}
            y={label.y}
            anchor={label.anchor}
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
