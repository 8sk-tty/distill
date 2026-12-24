// The waterfall plot (docs/design/v1/m4.md 3.9): a stacked bar chart of an invisible base and the drawn step. An
// increase is the positive colour, a decrease the negative one, a total the first palette colour, each with the cue
// besides colour of `toneStyles`. Above a bar: its increment (a total: its value) and, above that, the document's
// cumulative value; an annotation on the series goes above both. These are one layer over the bars, outside the
// clip an explicit min / max puts on them.
import {
  Bar,
  BarChart,
  DefaultZIndexes,
  usePlotArea,
  useXAxisScale,
  useYAxisScale,
  XAxis,
  ZIndexLayer,
} from "recharts";
import type { Row } from "@8sk-tty/distill-schema";
import type { ChartAdapterProps } from "../adapter.ts";
import { valueAxis } from "../cartesian.tsx";
import { gridElement } from "../grid.tsx";
import { ANIMATION_MS } from "../logic.ts";
import { hitBox, Mark } from "../mark-layer.tsx";
import {
  annotationElements,
  halo,
  pointShape,
  referenceLineElements,
  type TextAnchor,
} from "../marks.tsx";
import type { AxisId, SeriesPlan } from "../plan.ts";
import { printTick } from "../print-tick.tsx";
import type { Drawing } from "./drawing.ts";
import {
  WATERFALL_FONT_SIZE,
  waterfallBars,
  waterfallPlacement,
  type WaterfallBar,
} from "./models.ts";
import { tipTooltip } from "./tip.tsx";

/** Room above the labels for an annotation lifted over them. */
const NOTE_HEADROOM = 24;

interface Datum extends WaterfallBar {
  at: Row[string];
  rowIndex: number;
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
}: StepProps & { p: ChartAdapterProps }) {
  if (payload === undefined || payload.kind === undefined) return null;
  const { themeColors } = p;
  const color =
    payload.kind === "total"
      ? (p.series[0]?.color ?? themeColors.mutedFg.color)
      : themeColors[payload.kind === "increase" ? "positive" : "negative"].color;
  const style = p.toneStyles?.[payload.kind];
  const step = (
    <g data-distill-waterfall-step={payload.kind}>
      <rect
        x={x}
        y={Math.min(y, y + height)}
        width={width}
        height={Math.abs(height)}
        fill={style?.patternId ? `url(#${style.patternId})` : color}
        // the edge of a pattern, whose tile is card-coloured
        {...(style?.dash || style?.patternId ? { stroke: color } : {})}
        {...(style?.dash ? { strokeDasharray: style.dash } : {})}
      />
    </g>
  );
  // a decrease and a total below zero hang from the baseline side: their box grows downwards
  const down = payload.kind === "decrease" || (payload.kind === "total" && payload.base < 0);
  return (
    <Mark rowIndex={payload.rowIndex} field={p.series[0]?.key ?? ""}>
      {step}
      {p.onMarkClick !== undefined && (
        <rect {...hitBox({ x, y, width, height }, down ? "down" : "up")} fill="transparent" />
      )}
    </Mark>
  );
}

/**
 * The places of the rows on the category axis, as Recharts lays it out: a row with a null category has none.
 * With a repeated category the axis goes by row instead, so every row, a null one too, has its own place.
 * `values` is what the axis scale takes for each row, `positions` the row's place among the `count` places.
 */
function categoryPlaces(data: readonly Datum[]) {
  const named = data.map((d) => d.at).filter((at) => at !== null && at !== undefined);
  const byRow = new Set(named).size < named.length;
  const positions = data.map((d, i) => (byRow ? i : named.indexOf(d.at as (typeof named)[number])));
  const values = data.map((d, i) => (byRow ? i : d.at));
  return { count: byRow ? data.length : named.length, positions, values };
}

/** The numbers above the bars and the annotations on them, placed by the two axis scales. */
function AboveBars({
  p,
  data,
  axisId,
  bounds,
  notes,
  anchorOf,
}: {
  p: ChartAdapterProps;
  data: Datum[];
  axisId: AxisId;
  bounds: { min?: number | undefined; max?: number | undefined };
  notes: ChartAdapterProps["marks"]["annotations"];
  anchorOf: (x: string | number) => TextAnchor;
}) {
  const plot = usePlotArea();
  const scale = useYAxisScale(axisId);
  const xScale = useXAxisScale();
  if (plot === undefined || scale === undefined || xScale === undefined) return null;
  const { themeColors, marks } = p;
  // A label is centred on its bar: wider than the category slot, it would run into the neighbours' (the tooltip
  // still has it).
  const places = categoryPlaces(data);
  const slot = plot.width / Math.max(1, places.count);
  const centre = (i: number) =>
    (places.positions[i] ?? -1) < 0
      ? undefined
      : xScale(places.values[i] as string | number, { position: "middle" });
  const placed = data.map((d) =>
    d.kind === undefined ? undefined : waterfallPlacement(d, bounds, slot),
  );
  return (
    <ZIndexLayer zIndex={DefaultZIndexes.label}>
      {placed.map((label, i) => {
        const y = label?.at === undefined ? undefined : scale(label.at);
        const x = centre(i);
        if (label === undefined || x === undefined || y === undefined) return null;
        const text = {
          x,
          textAnchor: "middle",
          fontSize: WATERFALL_FONT_SIZE,
          ...halo(themeColors),
        } as const;
        return (
          // a zero step's label lies on its hit box, so the labels take no pointer
          // oxlint-disable-next-line react/no-array-index-key -- one label group per row, in row order
          <g key={i} pointerEvents="none">
            {label.value !== undefined && (
              <text {...text} data-distill-waterfall-value="" y={y - 4} fill={themeColors.fg.color}>
                {label.value}
              </text>
            )}
            {label.cumulative !== undefined && (
              <text
                {...text}
                data-distill-waterfall-cumulative=""
                y={y - 18}
                fill={themeColors.mutedFg.color}
              >
                {label.cumulative}
              </text>
            )}
          </g>
        );
      })}
      {notes.map((a) => {
        const i = data.findIndex((d) => String(d.at) === String(a.x));
        const y = a.y === undefined ? undefined : scale(a.y);
        const x = i < 0 ? undefined : centre(i);
        if (x === undefined || y === undefined) return null;
        const Note = pointShape({
          text: marks.numbered ? undefined : a.text,
          n: a.n,
          anchor: anchorOf(a.x),
          colors: themeColors,
        });
        return (
          // a note lies over its bar, so it takes no pointer when the bar can be operated
          <g key={`note:${a.index}`} pointerEvents={p.onMarkClick ? "none" : undefined}>
            {Note({ cx: x, cy: y - (placed[i]?.lift ?? 0) })}
          </g>
        );
      })}
    </ZIndexLayer>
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
  const data: Datum[] = bars.map((bar, i) => ({
    ...bar,
    at: p.rows[i]?.[p.x.key] ?? null,
    rowIndex: i,
  }));
  const { marks, themeColors } = p;
  const printed = p.target === "print";
  // Marks on a bar are drawn with its labels (`AboveBars`); those on a category alone, as on every chart.
  const onBar = marks.annotations.filter((n) => n.series !== undefined && n.y !== undefined);
  const onCategory = marks.annotations.filter((n) => !onBar.includes(n));
  const anchorOf = (x: string | number): TextAnchor => {
    const places = categoryPlaces(data);
    const at = places.positions[data.findIndex((d) => String(d.at) === String(x))] ?? -1;
    if (places.count < 2 || at < 0) return "middle";
    return at === 0 ? "start" : at === places.count - 1 ? "end" : "middle";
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
        margin={{
          top: (p.extra["cumulative"] ? 34 : 20) + (onBar.length > 0 ? NOTE_HEADROOM : 0),
          right: 8,
          bottom: 0,
          left: 0,
        }}
        accessibilityLayer={false}
      >
        {gridElement(p.options.grid ?? "horizontal", themeColors, axisId)}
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
          shape={(props: StepProps) => <Step {...props} p={p} />}
        />
        {referenceLineElements(marks.referenceLines, {
          formatX,
          formatNumber: p.formatNumber,
          axisFormats: p.axisFormat,
          anchorAxis: axisId,
          colors: themeColors,
          inert: p.onMarkClick !== undefined,
        })}
        {annotationElements(
          onCategory,
          marks.numbered,
          anchorOf,
          axisId,
          themeColors,
          p.onMarkClick !== undefined,
        )}
        <AboveBars
          p={p}
          data={data}
          axisId={axisId}
          bounds={{ min: axis?.min, max: axis?.max }}
          notes={onBar}
          anchorOf={anchorOf}
        />
      </BarChart>
    ),
  };
}
