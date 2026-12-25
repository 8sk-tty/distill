// The pie / donut drawing of the Recharts adapter (m3.md 3.10): one sector per drawn slice and a tooltip with the
// category, the value and the percent. The percent is only what `percentField` holds (R1).
// With `dataLabels` each slice's value is written outside it (label-layout.ts, data-labels.tsx).
import type { ComponentProps, Key } from "react";
import { Pie, PieChart, type PieSectorShapeProps, Sector, Tooltip } from "recharts";
import type { Tier } from "../../types.ts";
import type { ChartSlice, ChartThemeColors } from "./adapter.ts";
import { labelledKey, sliceLabels } from "./data-labels.tsx";
import { pieTexts } from "./label-layout.ts";
import { ANIMATION_MS } from "./logic.ts";
import { Mark } from "./mark-layer.tsx";
import { pieTooltipLines } from "./pie-logic.ts";

function PieTooltipContent(props: {
  active?: boolean;
  payload?: readonly { payload?: unknown }[];
  colors: ChartThemeColors;
}) {
  const slice = props.active ? (props.payload?.[0]?.payload as ChartSlice | undefined) : undefined;
  if (slice === undefined) return null;
  const [category, value, percent] = pieTooltipLines(slice);
  return (
    <div
      style={{
        background: props.colors.card.color,
        color: props.colors.cardFg.color,
        border: `1px solid ${props.colors.border.color}`,
        borderRadius: "var(--ds-radius)",
        fontSize: 12,
        padding: "6px 10px",
      }}
    >
      <div style={{ fontWeight: 600 }}>{category}</div>
      <div>{value}</div>
      {percent !== undefined && <div>{percent}</div>}
    </div>
  );
}

export function PieDrawing(p: {
  chartType: "pie" | "donut";
  /** The slices to draw: the hidden ones are already left out (angles are redrawn without them). */
  slices: readonly ChartSlice[];
  tier: Tier;
  animate: boolean;
  size: { width: number; height: number };
  printed: boolean;
  themeColors: ChartThemeColors;
  /** `dataLabels`: the pie is drawn smaller, with each value outside its slice. */
  labelled: boolean;
  /** The column of the slices' values. */
  field: string | undefined;
  /** The slices are marks (`mark-layer.tsx`). */
  wraps: boolean;
}) {
  const { field } = p;
  // Recharts spreads a datum onto its sector, so only what the sector and the tooltip read goes in.
  const data = p.slices.map((s) => ({
    key: s.key,
    label: s.label,
    value: s.value,
    valueText: s.valueText,
    percentText: s.percentText,
    // a pattern's tile and the usual outline are both card-coloured: without its own outline a thin patterned
    // slice would have no edge
    ...(s.style.patternId === undefined
      ? { fill: s.color }
      : { fill: `url(#${s.style.patternId})`, stroke: s.color }),
    rowIndex: s.rowIndex,
  }));
  return (
    <PieChart
      width={p.size.width}
      height={p.size.height}
      margin={{ top: 8, right: 8, bottom: 8, left: 8 }}
      accessibilityLayer={false}
    >
      {!p.printed && (
        <Tooltip
          key="tooltip"
          trigger={p.tier === "narrow" ? "click" : "hover"}
          isAnimationActive={false}
          content={<PieTooltipContent colors={p.themeColors} />}
        />
      )}
      <Pie
        key={labelledKey("pie", p.labelled, p.animate)}
        data={data}
        dataKey="value"
        nameKey="label"
        cx="50%"
        cy="50%"
        innerRadius={p.chartType === "donut" ? "55%" : 0}
        outerRadius={p.labelled ? "70%" : "85%"}
        startAngle={90}
        endAngle={-270}
        stroke={p.themeColors.card.color}
        isAnimationActive={p.animate}
        animationDuration={ANIMATION_MS}
        label={false}
        // Recharts puts its sector layer in the tab order; the focus belongs to the marks.
        rootTabIndex={-1}
        {...(p.wraps && field !== undefined
          ? {
              shape: (item: PieSectorShapeProps) => {
                // Recharts hands the key in with the props, and a key cannot be spread
                const { key: _key, ...sector } = item as PieSectorShapeProps &
                  ComponentProps<typeof Sector> & { key?: Key; payload?: (typeof data)[number] };
                const slice = sector.payload;
                if (slice === undefined) return <g />;
                return (
                  <Mark
                    rowIndex={slice.rowIndex}
                    field={field}
                    label={`${slice.label}, ${slice.valueText}${slice.percentText === undefined ? "" : ` (${slice.percentText})`}`}
                  >
                    <Sector {...sector} />
                  </Mark>
                );
              },
            }
          : {})}
      >
        {p.labelled &&
          sliceLabels(pieTexts(p.slices, p.size.width, p.size.height), p.size.width, p.themeColors)}
      </Pie>
    </PieChart>
  );
}
