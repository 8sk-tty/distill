// The bar / line / area drawing of the Recharts adapter: axes, grid, one Recharts series per planned series, the tooltip
// from `tooltip.tsx`, reference lines and annotation marks. It only renders the plan of `plan.ts` (which chart class,
// which axes, which series stack) and the marks it is given: the rules are there.
import type { Format, Row } from "@8sk-tty/distill-schema";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  XAxis,
  YAxis,
} from "recharts";
import type { Tier } from "../../types.ts";
import type { ChartAdapterProps, ChartMarks, ResolvedField, ResolvedSeries } from "./adapter.ts";
import { printTick } from "./print-tick.tsx";
import {
  ANIMATION_MS,
  maxVisibleTicks,
  thinValues,
  uniqueTickValues,
  X_KEY,
  yAxisClass,
  type ChartRow,
} from "./logic.ts";
import { annotationElements, referenceLineElements, type TextAnchor } from "./marks.tsx";
import { domainOf, isOneSided, type AxisId, type SeriesPlan } from "./plan.ts";
import { chartTooltip } from "./tooltip.tsx";

export interface CartesianPlotProps {
  x: ResolvedField;
  series: readonly ResolvedSeries[];
  /** Which chart, series and axes are drawn (`planSeries`). */
  plan: SeriesPlan;
  /** The reference lines and annotations that are drawn, planned by the Renderer. */
  marks: ChartMarks;
  /** Rows with the cumulative keys of stacked lines (own values stay in the rows). */
  rows: ChartRow[];
  axisFormat: ChartAdapterProps["axisFormat"];
  formatNumber: ChartAdapterProps["formatNumber"];
  themeColors: ChartAdapterProps["themeColors"];
  tier: Tier;
  animate: boolean;
  size: { width: number; height: number };
  /** target="print": no tooltip, and x labels that stay inside the fixed width. */
  printed: boolean;
  /** Zoomed-out print only: the width of each Y axis (`measureZoomedAxisWidths`); a missing axis stays automatic. */
  yAxisWidths: Partial<Record<AxisId, number>> | undefined;
}

/**
 * The `<YAxis>` element of a value axis, with the document's bounds and label. Also the value axis of the scatter and
 * waterfall plots (`adapters/`). A function that returns the element (not a component): Recharts reads its props.
 */
export function valueAxis(p: {
  id: AxisId;
  axis: NonNullable<SeriesPlan["axes"][AxisId]>;
  axisFormat: ChartAdapterProps["axisFormat"];
  formatNumber: ChartAdapterProps["formatNumber"];
  themeColors: ChartAdapterProps["themeColors"];
  /** Zoomed-out print only; automatic when absent. */
  width?: number | undefined;
}) {
  const { id, axis, themeColors } = p;
  const secondary = id === "secondary";
  const axisFormat: Format | undefined = p.axisFormat[id];
  return (
    <YAxis
      key={`y:${id}`}
      yAxisId={id}
      orientation={secondary ? "right" : "left"}
      width={p.width ?? "auto"}
      // The class on each label lets the print zoom correction measure this axis on its own (`yAxisClass`).
      tick={{ fill: themeColors.mutedFg.color, fontSize: 12, className: yAxisClass(id) }}
      tickLine={false}
      axisLine={false}
      domain={domainOf(axis)}
      // One bound given: the domain is already round (`domainOf`), so the ticks are the round values inside it, not
      // Recharts' outward rounding (which widens past the given bound).
      {...(isOneSided(axis) ? { niceTicks: "none" as const } : {})}
      // A bound that the document gave is the bound: data past it is clipped, not stretched to.
      allowDataOverflow={axis.min !== undefined || axis.max !== undefined}
      tickFormatter={(v: unknown) => p.formatNumber(typeof v === "number" ? v : null, axisFormat)}
      {...(axis.label !== undefined
        ? {
            label: {
              value: axis.label,
              angle: secondary ? 90 : -90,
              position: secondary ? "insideRight" : "insideLeft",
              style: { fill: themeColors.mutedFg.color, fontSize: 12, textAnchor: "middle" },
            } as const,
          }
        : {})}
    />
  );
}

export function CartesianPlot(p: CartesianPlotProps) {
  const { plan, marks, rows, tier, animate, themeColors } = p;
  const formatX = (v: unknown): string => p.x.format(v as Row[string]);
  // Each series is read with its own format (resolved by the Renderer), each axis with `axisFormat`.
  const formatValue = (v: unknown, field: string) =>
    p.series.find((s) => s.key === field)?.format(v as Row[string]) ?? String(v);
  const tick = { fill: themeColors.mutedFg.color, fontSize: 12 };

  const maxTicks = maxVisibleTicks(tier);
  const xValues = rows.map((r) => r[X_KEY] as string | number | null);
  const xTicks =
    maxTicks === undefined ? undefined : thinValues(uniqueTickValues(xValues), maxTicks);
  // An annotation's text starts / ends at the first / last category so it stays inside the figure.
  const anchorOf = (x: string | number): TextAnchor => {
    const at = xValues.findIndex((v) => String(v) === String(x));
    if (xValues.length < 2 || at < 0) return "middle";
    return at === 0 ? "start" : at === xValues.length - 1 ? "end" : "middle";
  };

  const chartProps = {
    data: rows,
    margin: { top: 8, right: 20, bottom: 0, left: 0 },
    accessibilityLayer: false,
    width: p.size.width,
    height: p.size.height,
  } as const;
  const common = { isAnimationActive: animate, animationDuration: ANIMATION_MS } as const;

  const yAxes = (["primary", "secondary"] as const).flatMap((id: AxisId) => {
    const axis = plan.axes[id];
    if (axis === undefined) return [];
    return [valueAxis({ ...p, id, axis, width: p.yAxisWidths?.[id] })];
  });

  const seriesElements = plan.series.map((s) => {
    if (s.hidden) return null;
    const resolved = p.series[s.index];
    const color = resolved?.color;
    const name = resolved?.label;
    const key = `${s.field}:${s.index}`;
    if (s.kind === "bar")
      return (
        <Bar
          key={key}
          yAxisId={s.axis}
          dataKey={s.dataKey}
          name={name}
          fill={color}
          stackId={s.stackId}
          maxBarSize={48}
          {...common}
        />
      );
    if (s.kind === "line")
      return (
        <Line
          key={key}
          yAxisId={s.axis}
          dataKey={s.dataKey}
          name={name}
          type="monotone"
          stroke={color}
          strokeWidth={2}
          dot={{ r: 3, fill: color, stroke: color }}
          activeDot={{ r: 5, fill: color, stroke: themeColors.card.color }}
          {...common}
        />
      );
    return (
      <Area
        key={key}
        yAxisId={s.axis}
        dataKey={s.dataKey}
        name={name}
        type="monotone"
        stroke={color}
        fill={color}
        fillOpacity={0.25}
        stackId={s.stackId}
        activeDot={{ r: 5, fill: color, stroke: themeColors.card.color }}
        {...common}
      />
    );
  });

  const children = [
    <CartesianGrid
      key="grid"
      vertical={false}
      stroke={themeColors.border.color}
      yAxisId={plan.axes.primary ? "primary" : "secondary"}
    />,
    <XAxis
      key="x"
      dataKey={X_KEY}
      // Print: the label measures itself and stays inside the svg (print-tick.tsx). Screen keeps the Recharts tick.
      tick={p.printed ? printTick(p.size.width) : tick}
      tickLine={false}
      axisLine={{ stroke: themeColors.border.color }}
      tickFormatter={formatX}
      {...(xTicks !== undefined
        ? { ticks: xTicks, interval: 0 }
        : { interval: "preserveStartEnd" as const })}
    />,
    ...yAxes,
    // No hover/focus tooltip in print.
    ...(p.printed ? [] : [chartTooltip({ tier, formatX, formatValue, colors: themeColors })]),
    ...seriesElements,
    ...referenceLineElements(marks.referenceLines, {
      formatX,
      formatNumber: p.formatNumber,
      axisFormats: p.axisFormat,
      anchorAxis: marks.anchorAxis,
      colors: themeColors,
    }),
    ...annotationElements(
      marks.annotations,
      marks.numbered,
      anchorOf,
      marks.anchorAxis,
      themeColors,
    ),
  ];

  if (plan.kind === "composed") return <ComposedChart {...chartProps}>{children}</ComposedChart>;
  if (plan.kind === "bar") return <BarChart {...chartProps}>{children}</BarChart>;
  if (plan.kind === "line") return <LineChart {...chartProps}>{children}</LineChart>;
  return <AreaChart {...chartProps}>{children}</AreaChart>;
}
