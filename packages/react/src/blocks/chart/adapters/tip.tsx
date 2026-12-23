// The tooltip of the scatter, heatmap, funnel and waterfall plots: the lines their models wrote for the mark under
// the pointer (`tip` on its datum), as text. Where points lie close (scatter), Recharts reports the one drawn last:
// the lines are then those of the point a click selects (`useAimedMark`).
import { Tooltip } from "recharts";
import type { Tier } from "../../../types.ts";
import type { ChartThemeColors } from "../adapter.ts";
import { useAimedMark } from "../mark-layer.tsx";

interface TipContentProps {
  active?: boolean | undefined;
  payload?: readonly { payload?: unknown }[] | undefined;
}

function TipLines({
  colors,
  hovered,
  byMark,
}: {
  colors: ChartThemeColors;
  hovered: readonly string[];
  byMark: ReadonlyMap<string, readonly string[]> | undefined;
}) {
  const aimed = useAimedMark();
  const tip = (aimed === undefined ? undefined : byMark?.get(aimed)) ?? hovered;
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
}

/** A function that returns the element (not a component): Recharts reads its props from the chart's children. */
export function tipTooltip(
  tier: Tier,
  colors: ChartThemeColors,
  byMark?: ReadonlyMap<string, readonly string[]>,
) {
  return (
    <Tooltip
      key="tooltip"
      trigger={tier === "narrow" ? "click" : "hover"}
      isAnimationActive={false}
      cursor={false}
      content={({ active, payload }: TipContentProps) => {
        const tip = (payload?.[0]?.payload as { tip?: string[] } | undefined)?.tip;
        if (!active || tip === undefined) return null;
        return <TipLines colors={colors} hovered={tip} byMark={byMark} />;
      }}
    />
  );
}
