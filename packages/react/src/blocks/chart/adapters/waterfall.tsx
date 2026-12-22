// The waterfall plot (docs/design/v1/m4.md 3.9): a stacked bar chart of an invisible base and the drawn step. An
// increase is the positive colour, a decrease the negative one, a total the first palette colour, each with the cue
// besides colour of `toneStyles`. Above a bar: its increment (a total: its value) and, above that, the document's
// cumulative value.
import { Bar, BarChart, CartesianGrid, usePlotArea, XAxis } from "recharts";
import type { Row } from "@8sk-tty/distill-schema";
import type { ChartAdapterProps } from "../adapter.ts";
import { valueAxis } from "../cartesian.tsx";
import { ANIMATION_MS } from "../logic.ts";
import { halo, annotationElements, referenceLineElements, type TextAnchor } from "../marks.tsx";
import type { SeriesPlan } from "../plan.ts";
import { printTick } from "../print-tick.tsx";
import type { Drawing } from "./drawing.ts";
import { textWidth } from "./heatmap-logic.ts";
import { waterfallBars, type WaterfallBar } from "./models.ts";
import { tipTooltip } from "./tip.tsx";

const FONT_SIZE = 11;

interface Datum extends WaterfallBar {
  at: Row[string];
}

interface StepProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  payload?: Datum;
}

function Step({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  payload,
  p,
  count,
}: StepProps & { p: ChartAdapterProps; count: number }) {
  const plot = usePlotArea();
  if (payload === undefined || payload.kind === undefined) return null;
  const { themeColors } = p;
  const color =
    payload.kind === "total"
      ? (p.series[0]?.color ?? themeColors.mutedFg.color)
      : themeColors[payload.kind === "increase" ? "positive" : "negative"].color;
  const style = p.toneStyles?.[payload.kind];
  const top = Math.min(y, y + height);
  const centre = x + width / 2;
  // A label is centred on its bar: wider than the bar's category slot, it would run into the neighbours' (the tooltip
  // still has it). The slot, not the bar, which `maxBarSize` caps.
  const slot = Math.max(width, (plot?.width ?? p.width) / count);
  const fits = (text: string) => textWidth(text, FONT_SIZE) <= slot;
  const text = { x: centre, textAnchor: "middle", fontSize: FONT_SIZE } as const;
  return (
    <g data-distill-waterfall-step={payload.kind}>
      <rect
        x={x}
        y={top}
        width={width}
        height={Math.abs(height)}
        fill={style?.patternId ? `url(#${style.patternId})` : color}
        {...(style?.dash ? { stroke: color, strokeDasharray: style.dash } : {})}
      />
      {payload.valueText !== undefined && fits(payload.valueText) && (
        <text {...text} {...halo(themeColors)} y={top - 4} fill={themeColors.fg.color}>
          {payload.valueText}
        </text>
      )}
      {payload.cumulativeText !== undefined && fits(payload.cumulativeText) && (
        <text
          {...text}
          {...halo(themeColors)}
          data-distill-waterfall-cumulative=""
          y={top - 18}
          fill={themeColors.mutedFg.color}
        >
          {payload.cumulativeText}
        </text>
      )}
    </g>
  );
}

export function waterfallDrawing(p: ChartAdapterProps, plan: SeriesPlan): Drawing {
  const series = p.series[0];
  const bars =
    series === undefined
      ? []
      : waterfallBars({
          rows: p.rows,
          x: p.x,
          series,
          totalFlag: p.extra["totalFlag"],
          cumulative: p.extra["cumulative"],
          formatNumber: p.formatNumber,
        });
  const data: Datum[] = bars.map((bar, i) => ({ ...bar, at: p.rows[i]?.[p.x.key] ?? null }));
  const { marks, themeColors } = p;
  const printed = p.target === "print";
  // An annotation on the series sits on top of its bar, not at the height of the increment the Renderer read.
  const annotations = marks.annotations.map((a) => {
    const bar = data.find((d) => String(d.at) === String(a.x));
    return a.y === undefined || bar === undefined ? a : { ...a, y: bar.base + bar.delta };
  });
  const anchorOf = (x: string | number): TextAnchor => {
    const at = data.findIndex((d) => String(d.at) === String(x));
    if (data.length < 2 || at < 0) return "middle";
    return at === 0 ? "start" : at === data.length - 1 ? "end" : "middle";
  };
  const formatX = (v: unknown): string => p.x.format(v as Row[string]);
  const axisId = marks.anchorAxis;
  const axis = plan.axes[axisId];
  return {
    groups: data.some((d) => d.kind !== undefined) ? 1 : 0,
    render: ({ animate, yAxisWidths }) => (
      <BarChart
        data={data}
        width={p.width}
        height={p.height}
        margin={{ top: p.extra["cumulative"] ? 34 : 20, right: 8, bottom: 0, left: 0 }}
        accessibilityLayer={false}
      >
        <CartesianGrid vertical={false} stroke={themeColors.border.color} yAxisId={axisId} />
        <XAxis
          dataKey="at"
          tick={printed ? printTick(p.width) : { fill: themeColors.mutedFg.color, fontSize: 12 }}
          tickLine={false}
          axisLine={{ stroke: themeColors.border.color }}
          tickFormatter={formatX}
          interval="preserveStartEnd"
        />
        {axis !== undefined &&
          valueAxis({
            id: axisId,
            axis,
            axisFormat: p.axisFormat,
            formatNumber: p.formatNumber,
            themeColors,
            width: yAxisWidths?.[axisId],
          })}
        {!printed && tipTooltip(p.tier, themeColors)}
        <Bar
          yAxisId={axisId}
          dataKey="base"
          stackId="waterfall"
          fill="transparent"
          stroke="none"
          tooltipType="none"
          legendType="none"
          isAnimationActive={animate}
          animationDuration={ANIMATION_MS}
          maxBarSize={48}
        />
        <Bar
          yAxisId={axisId}
          dataKey="delta"
          stackId="waterfall"
          maxBarSize={48}
          isAnimationActive={animate}
          animationDuration={ANIMATION_MS}
          shape={(props: StepProps) => <Step {...props} p={p} count={data.length} />}
        />
        {referenceLineElements(marks.referenceLines, {
          formatX,
          formatNumber: p.formatNumber,
          axisFormats: p.axisFormat,
          anchorAxis: axisId,
          colors: themeColors,
        })}
        {annotationElements(annotations, marks.numbered, anchorOf, axisId, themeColors)}
      </BarChart>
    ),
  };
}
