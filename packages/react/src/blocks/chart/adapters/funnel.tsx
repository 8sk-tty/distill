// The funnel plot (docs/design/v1/m4.md 3.9): one trapezoid per stage in the first series' colour, the stage name on
// its left, its value on its right, and the document's own conversion rate on the right of the boundary that leads
// into the stage. A label that does not fit its column is cut short; the tooltip has it in full. A stage of zero has
// its texts and no shape.
import { Funnel, FunnelChart } from "recharts";
import { extentOf } from "../../../extent.ts";
import type { ChartAdapterProps } from "../adapter.ts";
import { ANIMATION_MS } from "../logic.ts";
import { Mark } from "../mark-layer.tsx";
import type { Drawing } from "./drawing.ts";
import { fitText, SIDE_MAX, textWidth } from "./heatmap-logic.ts";
import { funnelStages, type FunnelStage } from "./models.ts";
import { tipTooltip } from "./tip.tsx";

const FONT_SIZE = 12;
const GAP = 8;
const columnWidth = (texts: string[], chartWidth: number) => {
  const longest = extentOf(texts.map((t) => textWidth(t, FONT_SIZE))).max;
  return Math.ceil(Math.min(chartWidth * SIDE_MAX, Math.max(0, longest)));
};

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
  field,
  seriesLabel,
  operable,
}: StageProps & {
  columns: { left: number; right: number; width: number };
  color: string;
  field: string;
  seriesLabel: string;
  operable: boolean;
  themeColors: ChartAdapterProps["themeColors"];
}) {
  if (payload === undefined) return null;
  const inset = (upperWidth - lowerWidth) / 2;
  const rightX = columns.width - columns.right;
  const middle = y + height / 2;
  const text = { fontSize: FONT_SIZE, dominantBaseline: "central" } as const;
  // the visible texts in their order, so that the accessible name holds them
  const texts = [payload.name, payload.valueText, payload.conversionText]
    .filter((t) => t !== undefined)
    .join(" ");
  const stage = (
    <g data-distill-funnel-stage="">
      {/* Recharts would still widen a zero stage towards the next one */}
      {payload.value > 0 && (
        <path
          d={`M${x} ${y}h${upperWidth}L${x + inset + lowerWidth} ${y + height}h${-lowerWidth}Z`}
          fill={color}
          stroke={themeColors.card.color}
        />
      )}
      <text {...text} x={columns.left} y={middle} textAnchor="end" fill={themeColors.fg.color}>
        {fitText(payload.name, columns.left)}
      </text>{" "}
      <text {...text} x={rightX + GAP} y={middle} fill={themeColors.fg.color}>
        {fitText(payload.valueText, columns.right)}
      </text>{" "}
      {payload.conversionText !== undefined && (
        <text
          {...text}
          data-distill-funnel-conversion=""
          x={rightX + GAP}
          y={y}
          fill={themeColors.mutedFg.color}
        >
          {fitText(payload.conversionText, columns.right)}
        </text>
      )}
    </g>
  );
  return (
    <Mark rowIndex={payload.rowIndex} field={field} label={`${texts}, ${seriesLabel}`}>
      {/* a stage of zero has no shape to click: its whole line takes the click */}
      {operable && payload.value === 0 && (
        <rect x={0} y={y} width={columns.width} height={Math.max(8, height)} fill="transparent" />
      )}
      {stage}
    </Mark>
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
  const patternId = series?.style.patternId;
  const color = series?.color ?? p.themeColors.mutedFg.color;
  const fill = patternId === undefined ? color : `url(#${patternId})`;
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
            <Stage
              {...props}
              columns={columns}
              color={fill}
              themeColors={p.themeColors}
              field={series?.key ?? ""}
              seriesLabel={series?.label ?? ""}
              operable={p.onMarkClick !== undefined}
            />
          )}
        />
      </FunnelChart>
    ),
  };
}
