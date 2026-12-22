// The tooltip of the scatter, heatmap, funnel and waterfall plots: the lines their models wrote for the mark under
// the pointer (`tip` on its datum), as text.
import { Tooltip } from "recharts";
import type { Tier } from "../../../types.ts";
import type { ChartThemeColors } from "../adapter.ts";

interface TipContentProps {
  active?: boolean | undefined;
  payload?: readonly { payload?: unknown }[] | undefined;
}

/** A function that returns the element (not a component): Recharts reads its props from the chart's children. */
export function tipTooltip(tier: Tier, colors: ChartThemeColors) {
  return (
    <Tooltip
      key="tooltip"
      trigger={tier === "narrow" ? "click" : "hover"}
      isAnimationActive={false}
      cursor={false}
      content={({ active, payload }: TipContentProps) => {
        const tip = (payload?.[0]?.payload as { tip?: string[] } | undefined)?.tip;
        if (!active || tip === undefined) return null;
        return (
          <div
            style={{
              background: colors.card.color,
              color: colors.cardFg.color,
              border: `1px solid ${colors.border.color}`,
              borderRadius: "var(--ds-radius)",
              padding: "4px 8px",
              fontSize: 12,
              whiteSpace: "nowrap",
            }}
          >
            {tip.map((text, i) => (
              <div key={i}>{text}</div>
            ))}
          </div>
        );
      }}
    />
  );
}
