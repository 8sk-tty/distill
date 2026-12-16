// The hover / tap tooltip of the cartesian plot. Split out of `index.tsx` (M3 T3a).
import { Tooltip } from "recharts";
import type { Tier } from "../../types.ts";
import { CURSOR_FILL, GRID, STACK_PREFIX, type ChartRow } from "./logic.ts";

/**
 * The `<Tooltip>` element of a bar / line / area chart. A function that returns the element (not a
 * component): Recharts reads its props from the chart's children. On narrow screens it opens on tap
 * (click), not hover. The heading is the x value, each row one series with its OWN value.
 */
export function chartTooltip(opts: {
  tier: Tier;
  formatX: (v: unknown) => string;
  formatValue: (v: unknown, field: string) => string;
}) {
  const { tier, formatX, formatValue } = opts;
  return (
    <Tooltip
      key="tooltip"
      trigger={tier === "narrow" ? "click" : "hover"}
      isAnimationActive={false}
      labelFormatter={formatX}
      formatter={(value, _name, item) => {
        // Each series shows its OWN value: for a stacked line the plotted value is the cumulative one.
        const key = String(item.dataKey);
        const field = key.startsWith(STACK_PREFIX) ? key.slice(STACK_PREFIX.length) : key;
        const own = (item.payload as ChartRow | undefined)?.[field];
        return formatValue(own ?? value, field);
      }}
      contentStyle={{
        background: "var(--ds-card)",
        color: "var(--ds-card-fg)",
        border: `1px solid ${GRID}`,
        borderRadius: "var(--ds-radius)",
        fontSize: 12,
      }}
      labelStyle={{ color: "var(--ds-card-fg)" }}
      itemStyle={{ color: "var(--ds-card-fg)" }}
      cursor={{ fill: CURSOR_FILL, stroke: GRID }}
    />
  );
}
