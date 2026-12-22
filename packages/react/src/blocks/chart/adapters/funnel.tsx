// The funnel plot (docs/design/v1/m4.md 3.9): one trapezoid per stage in the first series' colour, the stage name on
// its left, its value on its right, and the document's own conversion rate on the right of the boundary that leads
// into the stage. A label that does not fit its column is cut short; the tooltip has it in full.
import { Funnel, FunnelChart } from "recharts";
import type { ChartAdapterProps } from "../adapter.ts";
import { ANIMATION_MS } from "../logic.ts";
import type { Drawing } from "./drawing.ts";
import { textWidth } from "./heatmap-logic.ts";
import { funnelStages, type FunnelStage } from "./models.ts";
import { tipTooltip } from "./tip.tsx";

const FONT_SIZE = 12;
const GAP = 8;
/** The most of the chart's width one label column may take. */
const SIDE_MAX = 0.3;

function fit(text: string, max: number): string {
  if (textWidth(text, FONT_SIZE) <= max) return text;
  let cut = [...text];
  while (cut.length > 1 && textWidth(`${cut.join("")}…`, FONT_SIZE) > max) cut = cut.slice(0, -1);
  return `${cut.join("")}…`;
}

const columnWidth = (texts: string[], chartWidth: number) =>
  Math.ceil(
    Math.min(chartWidth * SIDE_MAX, Math.max(0, ...texts.map((t) => textWidth(t, FONT_SIZE)))),
  );

interface StageProps {
  x?: number;
  y?: number;
  upperWidth?: number;
  lowerWidth?: number;
  height?: number;
  payload?: FunnelStage;
}

function Stage({
  x = 0,
  y = 0,
  upperWidth = 0,
  lowerWidth = 0,
  height = 0,
  payload,
  columns,
  color,
  themeColors,
}: StageProps & {
  columns: { left: number; right: number; width: number };
  color: string;
  themeColors: ChartAdapterProps["themeColors"];
}) {
  if (payload === undefined) return null;
  const inset = (upperWidth - lowerWidth) / 2;
  const rightX = columns.width - columns.right;
  const middle = y + height / 2;
  const text = { fontSize: FONT_SIZE, dominantBaseline: "central" } as const;
  return (
    <g data-distill-funnel-stage="">
      <path
        d={`M${x} ${y}h${upperWidth}L${x + inset + lowerWidth} ${y + height}h${-lowerWidth}Z`}
        fill={color}
        stroke={themeColors.card.color}
      />
      <text {...text} x={columns.left} y={middle} textAnchor="end" fill={themeColors.fg.color}>
        {fit(payload.name, columns.left)}
      </text>
      <text {...text} x={rightX + GAP} y={middle} fill={themeColors.fg.color}>
        {fit(payload.valueText, columns.right)}
      </text>
      {payload.conversionText !== undefined && (
        <text
          {...text}
          data-distill-funnel-conversion=""
          x={rightX + GAP}
          y={y}
          fill={themeColors.mutedFg.color}
        >
          {fit(payload.conversionText, columns.right)}
        </text>
      )}
    </g>
  );
}

export function funnelDrawing(p: ChartAdapterProps): Drawing {
  const series = p.series[0];
  const stages =
    series === undefined
      ? []
      : funnelStages({ rows: p.rows, x: p.x, series, conversion: p.extra["conversion"] });
  const columns = {
    left: columnWidth(
      stages.map((s) => s.name),
      p.width,
    ),
    right: columnWidth(
      stages.flatMap((s) => [s.valueText, s.conversionText ?? ""]),
      p.width,
    ),
    width: p.width,
  };
  const color = series?.color ?? p.themeColors.mutedFg.color;
  return {
    groups: stages.length > 0 ? 1 : 0,
    render: ({ animate }) => (
      <FunnelChart
        width={p.width}
        height={p.height}
        margin={{ top: 4, right: columns.right + GAP, bottom: 4, left: columns.left + GAP }}
        accessibilityLayer={false}
      >
        {p.target !== "print" && tipTooltip(p.tier, p.themeColors)}
        <Funnel
          dataKey="value"
          nameKey="name"
          data={stages}
          lastShapeType="rectangle"
          isAnimationActive={animate}
          animationDuration={ANIMATION_MS}
          shape={(props: StageProps) => (
            <Stage {...props} columns={columns} color={color} themeColors={p.themeColors} />
          )}
        />
      </FunnelChart>
    ),
  };
}
