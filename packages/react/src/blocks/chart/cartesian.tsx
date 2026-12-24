// The bar / line / area drawing of the Recharts adapter: axes, grid, one Recharts series per planned series, the tooltip
// from `tooltip.tsx`, reference lines and annotation marks. It only renders the plan of `plan.ts` (which chart class,
// which axes, which series stack) and the marks it is given: the rules are there.
// The grid lines are grid.tsx's and the value labels data-labels.tsx's.
import type { Format, Row } from "@8sk-tty/distill-schema";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  ComposedChart,
  Line,
  LineChart,
  Rectangle,
  Symbols,
  XAxis,
  YAxis,
} from "recharts";
import { type ComponentProps, useState } from "react";
import type { Tier } from "../../types.ts";
import type {
  ChartAdapterProps,
  ChartMarks,
  ChartOptions,
  ResolvedField,
  ResolvedSeries,
} from "./adapter.ts";
import {
  labelledKey,
  LABEL_HEADROOM,
  LABEL_LIFT,
  NOTE_LABEL_HEADROOM,
  SeriesLabels,
  showsDataLabels,
  StackedAreaLabels,
} from "./data-labels.tsx";
import { createDrawnLabels } from "./drawn-labels.ts";
import { gridElement } from "./grid.tsx";
import { printTick } from "./print-tick.tsx";
import {
  ANIMATION_MS,
  categoryPlaces,
  maxVisibleTicks,
  thinValues,
  uniqueTickValues,
  X_KEY,
  yAxisClass,
  type ChartRow,
} from "./logic.ts";
import { hitBox, hitGrowth, Mark } from "./mark-layer.tsx";
import { annotationElements, referenceLineElements, type TextAnchor } from "./marks.tsx";
import { domainOf, isOneSided, type AxisId, type SeriesPlan } from "./plan.ts";
import { markerRows } from "./point-markers.ts";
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
  /** `dataLabels` and `grid` as `ChartAdapterProps.options` holds them. */
  dataLabels: ChartOptions["dataLabels"];
  grid: ChartOptions["grid"];
  tier: Tier;
  animate: boolean;
  size: { width: number; height: number };
  /** The marks are wrapped (`mark-layer.tsx`). */
  wraps: boolean;
  /** The marks can be clicked, so thin ones need a hit box. */
  operable: boolean;
  /** target="print": no tooltip, and x labels that stay inside the fixed width. */
  printed: boolean;
  /** The indexes of the rows the selection holds: their points keep their marker on a dense line. */
  selectedRows: ReadonlySet<number>;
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

interface BarShape {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  payload?: Record<string, unknown>;
}

interface DotShape {
  cx?: number;
  cy?: number;
  index?: number;
  payload?: Record<string, unknown>;
}

export function CartesianPlot(p: CartesianPlotProps) {
  const [drawn] = useState(createDrawnLabels);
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

  const labelled = showsDataLabels(
    p.dataLabels,
    tier,
    rows.length * plan.series.filter((s) => !s.hidden).length,
  );

  // An annotation on a mark whose value label sits at its end (not in a stacked segment) is raised above the label;
  // one on a category is raised above the plot, whose top a labelled mark may reach. The top margin goes by these
  // marks alone, not by which labels thinning leaves, so thinning never changes the layout.
  const liftOf = (a: ChartMarks["annotations"][number]): number =>
    labelled &&
    (a.y === undefined ||
      a.series === undefined ||
      plan.series.some(
        (s) => !s.hidden && s.field === a.series && (s.kind === "line" || s.stackId === undefined),
      ))
      ? LABEL_LIFT
      : 0;
  const headroom = marks.annotations.some((a) => liftOf(a) > 0)
    ? NOTE_LABEL_HEADROOM
    : LABEL_HEADROOM;

  // The note itself is raised only over a label that is drawn (`drawn-labels.ts`).
  const places = categoryPlaces(xValues);
  const noteLift = (a: ChartMarks["annotations"][number]) => {
    const by = liftOf(a);
    const place = places.positions[xValues.findIndex((v) => String(v) === String(a.x))] ?? -1;
    if (by === 0 || place < 0) return by;
    // a category note stands over the labels of every series shown
    const fields =
      a.y !== undefined && a.series !== undefined
        ? [a.series]
        : plan.series.filter((s) => !s.hidden).map((s) => s.field);
    return { by, subscribe: drawn.subscribe, over: () => drawn.has(place, fields) };
  };

  const chartProps = {
    data: rows,
    margin: { top: labelled ? headroom : 8, right: 20, bottom: 0, left: 0 },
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

  // Recharts hands a shape the chart row it draws; its index is the data row's.
  const rowIndexOf = new Map<unknown, number>(rows.map((r, i) => [r, i]));
  const seriesElements = plan.series.map((s) => {
    if (s.hidden) return null;
    const resolved = p.series[s.index];
    const color = resolved?.color;
    const name = resolved?.label;
    const key = labelledKey(`${s.field}:${s.index}`, labelled, animate);
    const field = s.field;
    // The cues besides colour of the palette preset (cues.ts): none in the default preset.
    const { dash, marker, patternId } = resolved?.style ?? {};
    const dashed = dash === undefined ? {} : { strokeDasharray: dash };
    const fill = patternId === undefined ? color : `url(#${patternId})`;
    // A marker takes the place of the dot, on some of the points only where they lie close (point-markers.ts).
    const marked =
      marker === undefined ? undefined : markerRows(rows.map((r) => r[field as keyof typeof r]));
    const dotOf = (cx: number, cy: number, rowIndex: number) => {
      if (marker === undefined) return <circle cx={cx} cy={cy} r={3} fill={color} stroke={color} />;
      // a selected point always shows: its marker is what tells it apart
      const shown = marked!.has(rowIndex) || p.selectedRows.has(rowIndex);
      if (marker === "none" || !shown) return null;
      return <Symbols cx={cx} cy={cy} type={marker} size={48} fill={color} stroke={color} />;
    };
    // A dot of a line or an area as a mark, with a hit box of 24px around it.
    const markDot = p.wraps
      ? (d: DotShape) => {
          const rowIndex = rowIndexOf.get(d.payload);
          const value = d.payload?.[field];
          if (rowIndex === undefined || value === null || value === undefined)
            return <g key={`none:${d.index}`} />;
          if (typeof d.cx !== "number" || typeof d.cy !== "number")
            return <g key={`none:${d.index}`} />;
          const dot = dotOf(d.cx, d.cy, rowIndex);
          return (
            <Mark key={rowIndex} rowIndex={rowIndex} field={field} line={s.index}>
              {p.operable && (
                <circle cx={d.cx} cy={d.cy} r={12} fill="transparent" data-distill-point-hit="" />
              )}
              {marker === undefined || !p.operable ? (
                dot
              ) : (
                // With markers, which point a click means still goes by an unseen dot on every point
                // (`nearestPoint`, mark-layer.tsx): a marker must not take the clicks of the points around it.
                <>
                  <circle cx={d.cx} cy={d.cy} r={3} fill="transparent" />
                  <g pointerEvents="none">{dot}</g>
                </>
              )}
            </Mark>
          );
        }
      : undefined;
    // over the dot under the pointer: it must not take the click from it
    const behind = p.operable ? ({ pointerEvents: "none" } as const) : {};
    const ring = { fill: color, stroke: themeColors.card.color, ...behind };
    const activeDot =
      marker === undefined || marker === "none"
        ? { r: 5, ...ring }
        : (d: DotShape) => (
            <Symbols key={d.index} cx={d.cx!} cy={d.cy!} type={marker} size={120} {...ring} />
          );
    // Recharts' own dots, where no cue changes them.
    const plainDot =
      marker === undefined
        ? { r: 3, fill: color, stroke: color }
        : (d: DotShape) => {
            const rowIndex = rowIndexOf.get(d.payload);
            const value = d.payload?.[field];
            const gap = value === null || value === undefined;
            if (rowIndex === undefined || gap || typeof d.cx !== "number")
              return <g key={`none:${d.index}`} />;
            return <g key={rowIndex}>{dotOf(d.cx, d.cy!, rowIndex)}</g>;
          };
    // Of an area over one row Recharts draws only a dot, which would take the pattern and the dash and break up.
    const loneDot =
      rows.length === 1 && (patternId !== undefined || dash !== undefined)
        ? (d: DotShape) =>
            // no value, no height: a circle without one would sit at the top edge
            typeof d.cy === "number" ? (
              <circle key={d.index} cx={d.cx} cy={d.cy} r={3} fill={color} stroke={color} />
            ) : (
              <g key={d.index} />
            )
        : undefined;
    const areaDot = markDot ?? loneDot;
    // the series Recharts has stacked under this one, and their values in a row
    const fieldsBelow =
      s.stackId === undefined
        ? []
        : plan.series
            .slice(0, plan.series.indexOf(s))
            .filter((o) => !o.hidden && o.kind === s.kind && o.stackId === s.stackId)
            .map((o) => o.field);
    const below = (row: unknown): number[] =>
      fieldsBelow.map((f) => Number((row as Record<string, unknown>)[f]) || 0);
    const labelProps = {
      field,
      rows,
      yAxisId: s.axis,
      width: p.size.width,
      colors: themeColors,
      drawn,
    };
    const labels =
      labelled &&
      resolved !== undefined &&
      (s.kind === "area" && s.stackId !== undefined ? (
        <StackedAreaLabels {...labelProps} format={resolved.format} below={fieldsBelow} />
      ) : (
        <SeriesLabels
          {...labelProps}
          format={resolved.format}
          kind={s.kind}
          stacked={s.stackId !== undefined || s.dataKey !== s.field}
        />
      ));
    if (s.kind === "bar")
      return (
        <Bar
          key={key}
          yAxisId={s.axis}
          dataKey={s.dataKey}
          name={name}
          fill={fill}
          {...(patternId === undefined ? {} : { stroke: color })}
          stackId={s.stackId}
          maxBarSize={48}
          // With labels, a shape of our own even where the marks are not wrapped: Recharts drops a bar of no height
          // before it reaches the labels, unless the bar has a custom shape.
          {...(labelled && !p.wraps
            ? {
                shape: (bar: BarShape) => (
                  <Rectangle {...(bar as ComponentProps<typeof Rectangle>)} />
                ),
              }
            : {})}
          {...(p.wraps
            ? {
                shape: (bar: BarShape) => {
                  const rowIndex = rowIndexOf.get(bar.payload);
                  const value = bar.payload?.[field];
                  if (rowIndex === undefined || value === null || value === undefined) return <g />;
                  return (
                    <Mark rowIndex={rowIndex} field={field} line={s.index}>
                      <Rectangle {...(bar as ComponentProps<typeof Rectangle>)} />
                      {p.operable && (
                        <rect
                          {...hitBox(bar, hitGrowth(Number(value), below(bar.payload)))}
                          fill="transparent"
                        />
                      )}
                    </Mark>
                  );
                },
              }
            : {})}
          {...common}
        >
          {labels}
        </Bar>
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
          {...dashed}
          dot={markDot ?? plainDot}
          activeDot={activeDot}
          {...common}
        >
          {labels}
        </Line>
      );
    return (
      <Area
        key={key}
        yAxisId={s.axis}
        dataKey={s.dataKey}
        name={name}
        type="monotone"
        stroke={color}
        fill={fill}
        // a pattern's strokes are thin: faded like a plain fill they would not be told apart
        fillOpacity={patternId === undefined ? 0.25 : 0.6}
        {...dashed}
        stackId={s.stackId}
        {...(areaDot ? { dot: areaDot } : {})}
        activeDot={activeDot}
        {...common}
      >
        {labels}
      </Area>
    );
  });

  const children = [
    gridElement(p.grid ?? "horizontal", themeColors, plan.axes.primary ? "primary" : "secondary"),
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
      inert: p.operable,
    }),
    ...annotationElements(
      marks.annotations,
      marks.numbered,
      anchorOf,
      marks.anchorAxis,
      themeColors,
      p.operable,
      noteLift,
    ),
  ];

  if (plan.kind === "composed") return <ComposedChart {...chartProps}>{children}</ComposedChart>;
  if (plan.kind === "bar") return <BarChart {...chartProps}>{children}</BarChart>;
  if (plan.kind === "line") return <LineChart {...chartProps}>{children}</LineChart>;
  return <AreaChart {...chartProps}>{children}</AreaChart>;
}
