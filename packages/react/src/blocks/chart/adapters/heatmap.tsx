// The heatmap plot (docs/design/v1/m4.md 3.9): a scatter chart on two category axes with one custom-shape cell per
// (x, y). Density is the first series' colour over the background; an empty cell is hatched; the value is written in
// cells that are large enough for its text, in the theme colour that contrasts with what is painted. Row labels are
// thinned when rows are lower than the text (print and slides, and on screen past the height cap: up to it the chart
// block grows to keep the rows high enough), and cut to their share of the width in print. Cells are separated by an
// outline in the card colour unless they are only a few pixels wide or high.
import { useId } from "react";
import { Scatter, ScatterChart, usePlotArea, XAxis, YAxis } from "recharts";
import type { ChartAdapterProps } from "../adapter.ts";
import { ANIMATION_MS, yAxisClass } from "../logic.ts";
import { printTick } from "../print-tick.tsx";
import type { Drawing } from "./drawing.ts";
import {
  cellDensity,
  cellLabelShown,
  cellOutlined,
  cellTextRole,
  fitRowLabel,
  heatmapGrid,
  rowLabelInterval,
} from "./heatmap-logic.ts";
import { tipTooltip } from "./tip.tsx";

interface Datum {
  col: string;
  row: string;
  /** Null: an empty cell. */
  density: number | null;
  text: string | undefined;
  textRole: "fg" | "bg";
  tip: string[];
}

interface CellProps {
  cx?: number;
  cy?: number;
  payload?: Datum;
  columns: number;
  lines: number;
  hatch: string;
  color: string;
  themeColors: ChartAdapterProps["themeColors"];
}

function HeatmapCell({ cx, cy, payload, columns, lines, hatch, color, themeColors }: CellProps) {
  const area = usePlotArea();
  if (area === undefined || cx === undefined || cy === undefined || payload === undefined)
    return null;
  const width = area.width / columns;
  const height = area.height / lines;
  const box = { x: cx - width / 2, y: cy - height / 2, width, height };
  return (
    <g data-distill-heatmap-cell="">
      {/* opaque under the colour, so that the text colour is chosen against what is painted */}
      <rect {...box} fill={themeColors.bg.color} />
      {payload.density === null ? (
        <rect {...box} fill={`url(#${hatch})`} />
      ) : (
        <rect {...box} fill={color} fillOpacity={payload.density} />
      )}
      {cellOutlined(width, height) && <rect {...box} fill="none" stroke={themeColors.card.color} />}
      {payload.text !== undefined && cellLabelShown(payload.text, width, height) && (
        <text
          x={cx}
          y={cy}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={11}
          fill={themeColors[payload.textRole].color}
        >
          {payload.text}
        </text>
      )}
    </g>
  );
}

/** A pattern id that is a valid fragment and differs for every chart on the page. */
function useHatchId(blockId: string): string {
  return `ds-hatch-${blockId}-${useId()}`.replace(/[^A-Za-z0-9_-]/g, "");
}

function HeatmapPlot({
  p,
  data,
  columns,
  lines,
  animate,
  yAxisWidth,
}: {
  p: ChartAdapterProps;
  data: Datum[];
  columns: number;
  lines: number;
  animate: boolean;
  yAxisWidth: number | undefined;
}) {
  const hatch = useHatchId(p.blockId);
  const { themeColors, extra } = p;
  const printed = p.target === "print";
  const tick = { fill: themeColors.mutedFg.color, fontSize: 12 };
  const color = p.series[0]?.color ?? themeColors.mutedFg.color;
  const formatRow = extra["y"]?.format;
  return (
    <ScatterChart
      width={p.width}
      height={p.height}
      margin={{ top: 4, right: 8, bottom: 0, left: 0 }}
      accessibilityLayer={false}
    >
      <defs>
        <pattern id={hatch} width="6" height="6" patternUnits="userSpaceOnUse">
          <path d="M-1 1 L1 -1 M0 6 L6 0 M5 7 L7 5" stroke={themeColors.mutedFg.color} />
        </pattern>
      </defs>
      <XAxis
        type="category"
        dataKey="col"
        scale="band"
        allowDuplicatedCategory={false}
        tick={printed ? printTick(p.width) : tick}
        tickLine={false}
        axisLine={false}
        interval="preserveStartEnd"
        tickFormatter={(v: string) => p.x.format(v)}
      />
      <YAxis
        yAxisId="primary"
        type="category"
        dataKey="row"
        scale="band"
        reversed
        allowDuplicatedCategory={false}
        width={yAxisWidth ?? "auto"}
        tick={{ ...tick, className: yAxisClass("primary") }}
        tickLine={false}
        axisLine={false}
        interval={rowLabelInterval(lines, p.height)}
        tickFormatter={(v: string) => {
          const label = formatRow?.(v) ?? v;
          return printed ? fitRowLabel(label, p.width) : label;
        }}
      />
      {!printed && tipTooltip(p.tier, themeColors)}
      <Scatter
        yAxisId="primary"
        data={data}
        isAnimationActive={animate}
        animationDuration={ANIMATION_MS}
        shape={(props: { cx?: number; cy?: number; payload?: Datum }) => (
          <HeatmapCell
            {...props}
            columns={columns}
            lines={lines}
            hatch={hatch}
            color={color}
            themeColors={themeColors}
          />
        )}
      />
    </ScatterChart>
  );
}

export function heatmapDrawing(p: ChartAdapterProps): Drawing {
  const rowField = p.extra["y"];
  const series = p.series[0];
  const grid =
    rowField === undefined || series === undefined
      ? undefined
      : heatmapGrid(p.rows, p.x.key, rowField.key, series.key);
  const data: Datum[] = (grid?.cells ?? []).map((cell) => {
    const density =
      cell.value === null ? null : cellDensity(cell.value, grid?.min ?? 0, grid?.max ?? 0);
    const text = cell.value === null ? undefined : series?.format(cell.value);
    return {
      col: cell.x,
      row: cell.y,
      density,
      text,
      textRole: cellTextRole(
        series?.resolvedColor,
        p.themeColors.fg.resolvedColor,
        p.themeColors.bg.resolvedColor,
        density ?? 0,
      ),
      tip: [
        `${p.x.label}: ${p.x.format(cell.x)}`,
        `${rowField?.label}: ${rowField?.format(cell.y)}`,
        `${series?.label}: ${text ?? p.labels.noValue}`,
      ],
    };
  });
  return {
    groups: data.length > 0 ? 1 : 0,
    render: ({ animate, yAxisWidths }) => (
      <HeatmapPlot
        p={p}
        data={data}
        columns={grid?.xs.length ?? 1}
        lines={grid?.ys.length ?? 1}
        animate={animate}
        yAxisWidth={yAxisWidths?.primary}
      />
    ),
  };
}
