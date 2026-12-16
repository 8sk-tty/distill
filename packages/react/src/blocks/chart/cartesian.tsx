// The bar / line / area plot of the chart block: axes, grid, one Recharts series per entry of
// `series`, and the tooltip from `tooltip.tsx`. Split out of `index.tsx` (M3 T3a).
import type { Column, Format } from "@8sk-tty/distill-schema";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from "recharts";
import type { Formatters, Tier } from "../../types.ts";
import {
  ANIMATION_MS,
  GRID,
  TICK,
  maxVisibleTicks,
  seriesColor,
  stackDataKey,
  thinValues,
  toFiniteNumber,
  uniqueTickValues,
  X_KEY,
  xFormatterKind,
  yAxisField,
  type ChartProps,
  type ChartRow,
  type SupportedChartType,
} from "./logic.ts";
import { chartTooltip } from "./tooltip.tsx";

export interface CartesianPlotProps {
  chartType: SupportedChartType;
  cp: ChartProps;
  columns: readonly Column[];
  rows: ChartRow[];
  /** stacked line: the lines are drawn from the cumulative values (own values stay in the rows). */
  stackLine: boolean;
  labels: string[];
  /** Series fields switched off in the legend: not drawn, but their colour index and place stay. */
  hidden: readonly string[];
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
  yAxisWidth: number | undefined;
}

export function CartesianPlot(p: CartesianPlotProps) {
  const { cp, columns, rows, format, tier, animate, printSize } = p;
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
  const seriesFormat = (field: string): Format | undefined => {
    const s = cp.series.find((x) => x.field === field);
    return s?.format ?? columns.find((c) => c.key === field)?.format;
  };
  const formatValue = (v: unknown, field: string) =>
    format.number(typeof v === "number" ? v : null, seriesFormat(field));
  // The Y axis has one scale, so it uses the format of the first series that is drawn.
  const yField = yAxisField(cp.series, p.hidden);

  const maxTicks = maxVisibleTicks(tier);
  const xTicks =
    maxTicks === undefined
      ? undefined
      : thinValues(uniqueTickValues(rows.map((r) => r[X_KEY] as string | number | null)), maxTicks);

  const chartProps = {
    data: rows,
    margin: { top: 8, right: 20, bottom: 0, left: 0 },
    accessibilityLayer: false,
  } as const;
  const stackId = cp.stacked ? "stack" : undefined;
  const common = { isAnimationActive: animate, animationDuration: ANIMATION_MS } as const;

  const children = [
    <CartesianGrid key="grid" vertical={false} stroke={GRID} />,
    <XAxis
      key="x"
      dataKey={X_KEY}
      tick={TICK}
      tickLine={false}
      axisLine={{ stroke: GRID }}
      tickFormatter={formatX}
      {...(xTicks !== undefined
        ? { ticks: xTicks, interval: 0 }
        : { interval: "preserveStartEnd" as const })}
    />,
    <YAxis
      key="y"
      width={p.yAxisWidth ?? "auto"}
      tick={TICK}
      tickLine={false}
      axisLine={false}
      tickFormatter={(v: unknown) => formatValue(v, yField)}
    />,
    // No hover/focus tooltip in print.
    ...(printSize === undefined ? [chartTooltip({ tier, formatX, formatValue })] : []),
    ...cp.series.map((s, i) => {
      if (p.hidden.includes(s.field)) return null;
      const color = seriesColor(i, p.colorCount);
      const name = p.labels[i];
      const key = `${s.field}:${i}`;
      if (p.chartType === "bar")
        return (
          <Bar
            key={key}
            dataKey={s.field}
            name={name}
            fill={color}
            stackId={stackId}
            maxBarSize={48}
            {...common}
          />
        );
      if (p.chartType === "line")
        return (
          <Line
            key={key}
            dataKey={p.stackLine ? stackDataKey(s.field) : s.field}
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
          dataKey={s.field}
          name={name}
          type="monotone"
          stroke={color}
          fill={color}
          fillOpacity={0.25}
          stackId={stackId}
          activeDot={{ r: 5, fill: color, stroke: "var(--ds-card)" }}
          {...common}
        />
      );
    }),
  ];

  const chart = (size?: { width: number; height: number }) => {
    const sized = size ? { ...chartProps, width: size.width, height: size.height } : chartProps;
    if (p.chartType === "bar") return <BarChart {...sized}>{children}</BarChart>;
    if (p.chartType === "line") return <LineChart {...sized}>{children}</LineChart>;
    return <AreaChart {...sized}>{children}</AreaChart>;
  };

  return (
    // role="img" wraps the plot only: the legend (real text) stays outside so it is not made presentational.
    // dir="ltr": Recharts does not mirror under an rtl page (S1 probe), so the interior is pinned left-to-right
    // (m3.md 7-2a fallback); the title, the legend and the notes keep the root direction.
    <div
      ref={p.plotRef}
      dir="ltr"
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- markup is frozen: a `div` with `role="img"` wraps the SVG plot; `<img>` cannot contain it
      role="img"
      aria-label={p.label}
      data-distill-chart-plot=""
      style={
        printSize
          ? { width: printSize.width, height: printSize.height }
          : { width: "100%", height: p.screenHeight }
      }
    >
      {printSize ? (
        chart(printSize)
      ) : (
        <ResponsiveContainer width="100%" height={p.screenHeight}>
          {chart()}
        </ResponsiveContainer>
      )}
    </div>
  );
}
