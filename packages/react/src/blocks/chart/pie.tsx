// The pie / donut plot of the chart block (m3.md 3.10): one sector per drawn slice, a tooltip with the category,
// the value and the percent, and the donut's centre value. The percent is only what `percentField` holds (R1).
import { Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import type { Formatters, Tier } from "../../types.ts";
import { useId } from "react";
import { ANIMATION_MS, GRID, seriesColor, type ChartProps } from "./logic.ts";
import { pieTooltipLines, type PieSlice } from "./pie-logic.ts";

export interface PiePlotProps {
  chartType: "pie" | "donut";
  cp: ChartProps;
  /** The slices to draw: the hidden ones are already left out (angles are redrawn without them). */
  drawn: readonly PieSlice[];
  colorCount: number;
  format: Formatters;
  tier: Tier;
  animate: boolean;
  /** Set only for target="print": the chart then has this fixed size. */
  printSize: { width: number; height: number } | undefined;
  screenHeight: number;
  /** The name of the figure (`aria-label`). */
  label: string;
  /** What a screen reader hears for a centre value that has no label of its own (`messages.centerValueLabel`). */
  centerValueName: string;
  plotRef: React.RefObject<HTMLDivElement | null>;
}

/** The text in the middle of a donut, or undefined (pie, or no centerValue). */
function centerText(p: PiePlotProps): { value: string; label: string | undefined } | undefined {
  const c = p.cp.centerValue;
  if (p.chartType !== "donut" || c === undefined) return undefined;
  return { value: p.format.number(c.value, c.format), label: c.label };
}

function PieTooltipContent(props: {
  active?: boolean;
  payload?: readonly { payload?: unknown }[];
}) {
  const slice = props.active ? (props.payload?.[0]?.payload as PieSlice | undefined) : undefined;
  if (slice === undefined) return null;
  const [category, value, percent] = pieTooltipLines(slice);
  return (
    <div
      style={{
        background: "var(--ds-card)",
        color: "var(--ds-card-fg)",
        border: `1px solid ${GRID}`,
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

export function PiePlot(p: PiePlotProps) {
  const { printSize, animate, tier } = p;
  const centreId = useId();
  const data = p.drawn.map((s) => ({ ...s, fill: seriesColor(s.colorIndex, p.colorCount) }));
  const chart = (size?: { width: number; height: number }) => (
    <PieChart
      {...(size ? { width: size.width, height: size.height } : {})}
      margin={{ top: 8, right: 8, bottom: 8, left: 8 }}
      accessibilityLayer={false}
    >
      {printSize === undefined && (
        <Tooltip
          key="tooltip"
          trigger={tier === "narrow" ? "click" : "hover"}
          isAnimationActive={false}
          content={PieTooltipContent}
        />
      )}
      <Pie
        data={data}
        dataKey="value"
        nameKey="label"
        cx="50%"
        cy="50%"
        innerRadius={p.chartType === "donut" ? "55%" : 0}
        outerRadius="85%"
        startAngle={90}
        endAngle={-270}
        stroke="var(--ds-card)"
        isAnimationActive={animate}
        animationDuration={ANIMATION_MS}
        label={false}
      />
    </PieChart>
  );
  const centre = centerText(p);
  return (
    // The centre value is a sibling of the figure: text inside `role="img"` would be flattened into its name.
    <div style={{ position: "relative" }}>
      {/* dir="ltr": Recharts does not mirror under an rtl page (S1 probe), so the figure is pinned left-to-right
          (m3.md 7-2a fallback). The centre value below is centred, so it keeps the root direction like the legend. */}
      <div
        ref={p.plotRef}
        dir="ltr"
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- markup is frozen: a `div` with `role="img"` wraps the SVG plot; `<img>` cannot contain it
        role="img"
        aria-label={p.label}
        // The centre sits outside the figure (see above); the description links it back, so it is read with the figure.
        aria-describedby={centre !== undefined ? centreId : undefined}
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
      {centre !== undefined && (
        <div
          id={centreId}
          data-distill-chart-center=""
          className="ds:pointer-events-none ds:absolute ds:inset-0 ds:flex ds:flex-col ds:items-center ds:justify-center ds:text-center"
        >
          {/* With a label, the label says what the number is; without one, the number is named for a screen reader. */}
          {centre.label === undefined && <span className="ds:sr-only">{p.centerValueName}</span>}
          <span className="ds:text-xl ds:font-semibold ds:text-(color:--ds-card-fg)">
            {centre.value}
          </span>
          {centre.label !== undefined && (
            <span className="ds:text-xs ds:text-muted-fg">{centre.label}</span>
          )}
        </div>
      )}
    </div>
  );
}
