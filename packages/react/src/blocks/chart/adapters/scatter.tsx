// The scatter and bubble plot (docs/design/v1/m4.md 3.9): two number axes, one set of points per series. With `size`
// a point's area comes from `scatterSeries` (radius 4 to 16 px), and the z axis hands that area through as it is.
import type { ComponentProps } from "react";
import { Scatter, ScatterChart, Symbols, XAxis, ZAxis } from "recharts";
import type { ChartAdapterProps } from "../adapter.ts";
import { valueAxis } from "../cartesian.tsx";
import {
  createChartTexts,
  labelledKey,
  switchedKey,
  LABEL_HEADROOM,
  LABEL_LIFT,
  NOTE_LABEL_HEADROOM,
  SeriesLabels,
  showsDataLabels,
} from "../data-labels.tsx";
import { gridElement } from "../grid.tsx";
import { pointTexts } from "../label-layout.ts";
import { ANIMATION_MS } from "../logic.ts";
import { Mark, markId, wrapsMarks } from "../mark-layer.tsx";
import {
  annotationElements,
  referenceLineElements,
  referenceLineText,
  type TextAnchor,
} from "../marks.tsx";
import type { SeriesPlan } from "../plan.ts";
import { printTick } from "../print-tick.tsx";
import type { Drawing } from "./drawing.ts";
import { scatterSeries, type ScatterPoint } from "./models.ts";
import { tipTooltip } from "./tip.tsx";

/** px² of a bubble with radius 4 and with radius 16 (`bubbleRadius`). */
const AREA: [number, number] = [Math.PI * 4 * 4, Math.PI * 16 * 16];

type Shape = Exclude<NonNullable<ChartAdapterProps["series"][number]["style"]["marker"]>, "none">;

/**
 * How far (px) the widest bubble of each shape reaches up and to a side from its centre. Every shape has the area of
 * the circle of radius 16 (the area carries the value), so the d3 triangle, diamond and cross stick out further.
 */
const REACH: Record<Shape, { up: number; side: number }> = {
  circle: { up: 16, side: 16 },
  square: { up: 16, side: 16 },
  triangle: { up: 25, side: 22 },
  diamond: { up: 27, side: 16 },
  cross: { up: 20, side: 20 },
};

const shapeOf = (marker: Shape | "none" | undefined): Shape =>
  marker === undefined || marker === "none" ? "circle" : marker;

type PointShape = ComponentProps<typeof Symbols> & {
  cx?: number;
  cy?: number;
  payload?: ScatterPoint;
};

export function scatterDrawing(p: ChartAdapterProps, plan: SeriesPlan): Drawing {
  const sets = scatterSeries({
    rows: p.rows,
    x: p.x,
    series: p.series.map((s) => ({ field: s, hidden: s.hidden })),
    size: p.extra["size"],
    pointLabel: p.extra["pointLabel"],
  });
  const bubbles = p.extra["size"] !== undefined;
  // each point's lines by the id of its mark (`Mark`)
  const tips = new Map(
    sets.flatMap((set) =>
      set.points.map((point) => [
        markId(p.series[set.index]!.key, set.index, point.rowIndex),
        point.tip,
      ]),
    ),
  );
  const { marks, themeColors } = p;
  const printed = p.target === "print";
  const axisId = marks.anchorAxis;
  const xs = sets.flatMap((set) => set.points.map((point) => point.x));
  const lo = xs.reduce((a, b) => Math.min(a, b), Infinity);
  const hi = xs.reduce((a, b) => Math.max(a, b), -Infinity);
  const anchorOf = (x: string | number): TextAnchor =>
    Number(x) <= lo ? "start" : Number(x) >= hi ? "end" : "middle";
  const formatX = (v: unknown): string => p.x.format(v as number);
  // Room for the widest bubble of the shapes drawn, so that a point on the edge of the data is not cut off.
  const reach = sets.map((set) => REACH[shapeOf(p.series[set.index]!.style.marker)]);
  const pad = bubbles ? Math.max(16, ...reach.map((r) => r.side)) : 6;
  const top = bubbles ? Math.max(16, ...reach.map((r) => r.up)) : 16;
  const labelled = showsDataLabels(
    p.options.dataLabels,
    p.tier,
    sets.reduce((n, set) => n + set.points.length, 0),
  );
  /** How far a shape's top is above its centre, as a share of its radius. */
  const riseOf = (index: number): number =>
    REACH[shapeOf(p.series[index]!.style.marker)].up / REACH.circle.up;
  // An annotation on a labelled point is raised above the label, which is above the point's shape; one on an x is
  // raised above the plot, clear of the label of the tallest shape on its top edge.
  const liftOf = (a: ChartAdapterProps["marks"]["annotations"][number]): number => {
    if (!labelled) return 0;
    if (a.y === undefined || a.series === undefined) {
      return bubbles ? top + LABEL_LIFT - 4 : LABEL_LIFT;
    }
    const set = sets.find((s) => p.series[s.index]!.key === a.series);
    if (set === undefined) return 0;
    const area = set.points.find((point) => point.x === a.x && point.y === a.y)?.area;
    if (area === undefined) return LABEL_LIFT;
    return Math.sqrt(area / Math.PI) * riseOf(set.index) + LABEL_LIFT - 4;
  };
  const headroom = marks.annotations.some((a) => liftOf(a) > 0)
    ? NOTE_LABEL_HEADROOM
    : LABEL_HEADROOM;
  // A bubble reaches up past its centre, and its label sits above that; a plain point's label fits in the headroom.
  const marginTop = !labelled ? top : bubbles ? top + headroom : Math.max(top, headroom);
  const axisOf = (index: number) => plan.series.find((s) => s.index === index)?.axis ?? "primary";
  const clipped = (id: "primary" | "secondary"): boolean =>
    plan.axes[id]?.min !== undefined || plan.axes[id]?.max !== undefined;
  const referenceFormat = { formatX, formatNumber: p.formatNumber, axisFormats: p.axisFormat };
  const useTexts = createChartTexts({
    series: [],
    rows: [],
    format: String,
    labelled,
    axes: plan.axes,
    annotations: marks.annotations.map((a) => ({ ...a, anchor: anchorOf(a.x), lift: liftOf(a) })),
    numbered: marks.numbered,
    references: marks.referenceLines.map((line) => ({
      index: line.index,
      axis: line.axis,
      value: line.value,
      text: referenceLineText(line, referenceFormat),
    })),
    width: p.width,
    own: (frame) => ({
      values: labelled
        ? pointTexts(
            sets.map((set) => ({
              series: set.index,
              axis: axisOf(set.index),
              rise: bubbles ? riseOf(set.index) : 1,
              clipped: clipped(axisOf(set.index)),
              format: p.series[set.index]!.format,
              points: set.points,
            })),
            frame,
            p.width,
          )
        : [],
    }),
  });
  return {
    groups: sets.filter((set) => set.points.length > 0).length,
    render: ({ animate, yAxisWidths }) => (
      <ScatterChart
        width={p.width}
        height={p.height}
        margin={{
          top: marginTop,
          right: 16,
          bottom: 0,
          left: 0,
        }}
        accessibilityLayer={false}
      >
        {gridElement(p.options.grid ?? "both", themeColors, axisId)}
        <XAxis
          type="number"
          dataKey="x"
          domain={["auto", "auto"]}
          padding={{ left: pad, right: pad }}
          tick={printed ? printTick(p.width) : { fill: themeColors.mutedFg.color, fontSize: 12 }}
          tickLine={false}
          axisLine={{ stroke: themeColors.border.color }}
          tickFormatter={formatX}
        />
        {(["primary", "secondary"] as const).map((id) => {
          const axis = plan.axes[id];
          return axis === undefined
            ? null
            : valueAxis({
                id,
                axis,
                axisFormat: p.axisFormat,
                formatNumber: p.formatNumber,
                themeColors,
                width: yAxisWidths?.[id],
              });
        })}
        {bubbles && <ZAxis type="number" dataKey="area" domain={AREA} range={AREA} />}
        {!printed && tipTooltip(p.tier, themeColors, tips)}
        {sets.map((set) => {
          const series = p.series[set.index]!;
          const { marker: shape } = series.style;
          const marker = shapeOf(shape);
          const yAxisId = axisOf(set.index);
          return (
            <Scatter
              key={labelledKey(`${series.key}:${switchedKey(p.series)}`, labelled, animate)}
              name={series.label}
              yAxisId={yAxisId}
              data={set.points}
              dataKey="y"
              fill={series.style.patternId ? `url(#${series.style.patternId})` : series.color}
              {...(bubbles ? { fillOpacity: 0.7, stroke: series.color } : {})}
              {...(shape === undefined ? {} : { shape: marker })}
              {...(wrapsMarks(p)
                ? {
                    shape: (dot: PointShape) => {
                      const point = dot.payload;
                      if (point === undefined) return <g />;
                      return (
                        <Mark rowIndex={point.rowIndex} field={series.key} line={set.index}>
                          {p.onMarkClick !== undefined && (
                            <circle
                              cx={dot.cx}
                              cy={dot.cy}
                              r={12}
                              fill="transparent"
                              data-distill-point-hit=""
                            />
                          )}
                          <Symbols {...dot} type={marker} />
                        </Mark>
                      );
                    },
                  }
                : {})}
              isAnimationActive={animate}
              animationDuration={ANIMATION_MS}
            >
              {labelled && (
                <SeriesLabels
                  series={set.index}
                  useTexts={useTexts}
                  width={p.width}
                  colors={themeColors}
                  rowIndexOf={{ get: (point) => (point as ScatterPoint | undefined)?.rowIndex }}
                />
              )}
            </Scatter>
          );
        })}
        {referenceLineElements(marks.referenceLines, {
          ...referenceFormat,
          useTexts,
          anchorAxis: axisId,
          colors: themeColors,
          inert: p.onMarkClick !== undefined,
        })}
        {annotationElements(
          marks.annotations,
          marks.numbered,
          anchorOf,
          axisId,
          themeColors,
          p.onMarkClick !== undefined,
          liftOf,
        )}
      </ScatterChart>
    ),
  };
}
