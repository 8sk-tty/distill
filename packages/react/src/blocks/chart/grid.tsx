// The grid lines of `grid` (docs/design/v1/m7.md 3.2). "horizontal" draws the value axis' lines, "both" also the
// category axis'. A function, not a component: the element has to be a direct child of the chart.
import type { ReactElement } from "react";
import { CartesianGrid } from "recharts";
import type { ChartOptions, ChartThemeColors } from "./adapter.ts";
import type { AxisId } from "./plan.ts";

export function gridElement(
  grid: NonNullable<ChartOptions["grid"]>,
  colors: ChartThemeColors,
  yAxisId: AxisId,
): ReactElement | null {
  if (grid === "none") return null;
  return (
    <CartesianGrid
      key="grid"
      vertical={grid === "both"}
      stroke={colors.border.color}
      yAxisId={yAxisId}
    />
  );
}
