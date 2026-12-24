// The scatter and bubble plot (docs/design/v1/m4.md 3.9): two number axes, one set of points per series. With `size`
// a point's area comes from `scatterSeries` (radius 4 to 16 px), and the z axis hands that area through as it is.
import type { ComponentProps } from "react";
import { CartesianGrid, Scatter, ScatterChart, Symbols, XAxis, ZAxis } from "recharts";
import type { ChartAdapterProps } from "../adapter.ts";
import { valueAxis } from "../cartesian.tsx";
import { ANIMATION_MS } from "../logic.ts";
import { Mark, markId, wrapsMarks } from "../mark-layer.tsx";
import { annotationElements, referenceLineElements, type TextAnchor } from "../marks.tsx";
import type { SeriesPlan } from "../plan.ts";
import { printTick } from "../print-tick.tsx";
import type { Drawing } from "./drawing.ts";
import { scatterSeries, type ScatterPoint } from "./models.ts";
import { tipTooltip } from "./tip.tsx";

/** px² of a bubble with radius 4 and with radius 16 (`bubbleRadius`). */
const AREA: [number, number] = [Math.PI * 4 * 4, Math.PI * 16 * 16];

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
  // Room for the widest bubble, so that a point on the edge of the data is not cut off.
  const pad = bubbles ? 16 : 6;
  return {
    groups: sets.filter((set) => set.points.length > 0).length,
    render: ({ animate, yAxisWidths }) => (
      <ScatterChart
        width={p.width}
        height={p.height}
        margin={{ top: 16, right: 16, bottom: 0, left: 0 }}
        accessibilityLayer={false}
      >
        <CartesianGrid stroke={themeColors.border.color} yAxisId={axisId} />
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
          const marker = shape === undefined || shape === "none" ? "circle" : shape;
          return (
            <Scatter
              key={series.key}
              name={series.label}
              yAxisId={plan.series.find((s) => s.index === set.index)?.axis ?? "primary"}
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
            />
          );
        })}
        {referenceLineElements(marks.referenceLines, {
          formatX,
          formatNumber: p.formatNumber,
          axisFormats: p.axisFormat,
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
        )}
      </ScatterChart>
    ),
  };
}
