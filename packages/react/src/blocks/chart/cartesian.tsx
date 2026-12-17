// The bar / line / area plot of the chart block: axes, grid, one Recharts series per entry of `series`, the tooltip
// from `tooltip.tsx`, reference lines and annotation marks. It only renders the plan of `plan.ts` (which chart class,
// which axes, which series stack, which marks): the rules are there. Split out of `index.tsx` (M3 T3a, T3b).
import type { Column, Format } from "@8sk-tty/distill-schema";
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
import type { Formatters, Tier } from "../../types.ts";
import { PrintTick } from "./print-tick.tsx";
import {
  ANIMATION_MS,
  GRID,
  TICK,
  maxVisibleTicks,
  seriesColor,
  thinValues,
  toFiniteNumber,
  uniqueTickValues,
  X_KEY,
  xFormatterKind,
  yAxisClass,
  type ChartProps,
  type ChartRow,
} from "./logic.ts";
import { annotationElements, referenceLineElements, type TextAnchor } from "./marks.tsx";
import {
  domainOf,
  isOneSided,
  seriesFormatOf,
  type AxisId,
  type MarksPlan,
  type SeriesPlan,
} from "./plan.ts";
import { PlotBox } from "./plot-box.tsx";
import { chartTooltip } from "./tooltip.tsx";

export interface CartesianPlotProps {
  cp: ChartProps;
  /** Which chart, series and axes are drawn (`planSeries`). */
  plan: SeriesPlan;
  /** The reference lines and annotations that are drawn (`planMarks`). */
  marks: MarksPlan;
  /** A narrow screen: the annotation marks carry only a number; the text is in the list below the figure. */
  numberedMarks: boolean;
  columns: readonly Column[];
  /** Rows with the cumulative keys of stacked lines (own values stay in the rows). */
  rows: ChartRow[];
  labels: string[];
  /** Colours the series cycle over (the document palette's length, else 8). */
  colorCount: number;
  format: Formatters;
  tier: Tier;
  animate: boolean;
  /** Set only for target="print": the chart then has this fixed size. */
  printSize: { width: number; height: number } | undefined;
  screenHeight: number;
  label: string;
  plotRef: React.RefObject<HTMLDivElement | null>;
  /** Zoomed-out print only: the width of each Y axis (`measureZoomedAxisWidths`); a missing axis stays automatic. */
  yAxisWidths: Partial<Record<AxisId, number>> | undefined;
}

export function CartesianPlot(p: CartesianPlotProps) {
  const { cp, plan, marks, columns, rows, format, tier, animate, printSize } = p;
  const xColumn = columns.find((c) => c.key === cp.x);
  const kind = xFormatterKind(xColumn?.type);
  const formatX = (v: unknown): string => {
    if (v === null || v === undefined || v === "") return format.number(null);
    switch (kind) {
      case "date":
        return format.date(String(v), xColumn?.format);
      case "datetime":
        return format.datetime(String(v), xColumn?.format);
      case "number": {
        const n = toFiniteNumber(v);
        return n === undefined ? String(v) : format.number(n, xColumn?.format);
      }
      default:
        return String(v);
    }
  };
  // Each series is read with its own format (the series', else its column's), the axis with its own (`axes[id].format`,
  // else the first drawn series on it).
  const formatValue = (v: unknown, field: string) =>
    format.number(typeof v === "number" ? v : null, seriesFormatOf(cp, columns, field));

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
  } as const;
  const common = { isAnimationActive: animate, animationDuration: ANIMATION_MS } as const;

  // The axis a vertical mark (an x line, an annotation band) is hung on: any one that is drawn.
  const anchorAxis: AxisId = plan.axes.primary !== undefined ? "primary" : "secondary";
  const yAxes = (["primary", "secondary"] as const).flatMap((id: AxisId) => {
    const axis = plan.axes[id];
    if (axis === undefined) return [];
    const secondary = id === "secondary";
    const axisFormat: Format | undefined = axis.format;
    return [
      <YAxis
        key={`y:${id}`}
        yAxisId={id}
        orientation={secondary ? "right" : "left"}
        width={p.yAxisWidths?.[id] ?? "auto"}
        // The class on each label lets the print zoom correction measure this axis on its own (`yAxisClass`).
        tick={{ ...TICK, className: yAxisClass(id) }}
        tickLine={false}
        axisLine={false}
        domain={domainOf(axis)}
        // One bound given: the domain is already round (`domainOf`), so the ticks are the round values inside it, not
        // Recharts' outward rounding (which widens past the given bound).
        {...(isOneSided(axis) ? { niceTicks: "none" as const } : {})}
        // A bound that the document gave is the bound: data past it is clipped, not stretched to.
        allowDataOverflow={axis.min !== undefined || axis.max !== undefined}
        tickFormatter={(v: unknown) => format.number(typeof v === "number" ? v : null, axisFormat)}
        {...(axis.label !== undefined
          ? {
              label: {
                value: axis.label,
                angle: secondary ? 90 : -90,
                position: secondary ? "insideRight" : "insideLeft",
                style: { fill: "var(--ds-muted-fg)", fontSize: 12, textAnchor: "middle" },
              } as const,
            }
          : {})}
      />,
    ];
  });

  const seriesElements = plan.series.map((s) => {
    if (s.hidden) return null;
    const color = seriesColor(s.index, p.colorCount);
    const name = p.labels[s.index];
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
          activeDot={{ r: 5, fill: color, stroke: "var(--ds-card)" }}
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
        activeDot={{ r: 5, fill: color, stroke: "var(--ds-card)" }}
        {...common}
      />
    );
  });

  const children = [
    <CartesianGrid
      key="grid"
      vertical={false}
      stroke={GRID}
      yAxisId={plan.axes.primary ? "primary" : "secondary"}
    />,
    <XAxis
      key="x"
      dataKey={X_KEY}
      // Print: the label measures itself and stays inside the svg (print-tick.tsx). Screen keeps the Recharts tick.
      tick={
        printSize === undefined
          ? TICK
          : (tick) => <PrintTick {...tick} {...TICK} chartWidth={printSize.width} />
      }
      tickLine={false}
      axisLine={{ stroke: GRID }}
      tickFormatter={formatX}
      {...(xTicks !== undefined
        ? { ticks: xTicks, interval: 0 }
        : { interval: "preserveStartEnd" as const })}
    />,
    ...yAxes,
    // No hover/focus tooltip in print.
    ...(printSize === undefined ? [chartTooltip({ tier, formatX, formatValue })] : []),
    ...seriesElements,
    ...referenceLineElements(marks.referenceLines, {
      format,
      formatX,
      axisFormats: { primary: plan.axes.primary?.format, secondary: plan.axes.secondary?.format },
      anchorAxis,
    }),
    ...annotationElements(marks.annotations, p.numberedMarks, anchorOf, anchorAxis),
  ];

  const chart = (size?: { width: number; height: number }) => {
    const sized = size ? { ...chartProps, width: size.width, height: size.height } : chartProps;
    if (plan.kind === "composed") return <ComposedChart {...sized}>{children}</ComposedChart>;
    if (plan.kind === "bar") return <BarChart {...sized}>{children}</BarChart>;
    if (plan.kind === "line") return <LineChart {...sized}>{children}</LineChart>;
    return <AreaChart {...sized}>{children}</AreaChart>;
  };

  return (
    <PlotBox
      plotRef={p.plotRef}
      label={p.label}
      printSize={printSize}
      screenHeight={p.screenHeight}
      chart={chart}
    />
  );
}
