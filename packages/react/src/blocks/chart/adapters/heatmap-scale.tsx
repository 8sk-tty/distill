// The colour strip under a heatmap (docs/design/v1/m4.md 3.9), drawn by the Renderer: the densities of the cells from
// the lowest to the highest, without numbers. Decoration: the values are in the cells and their tooltip.
import type { ReactElement } from "react";
import { DENSITY_MIN } from "./heatmap-logic.ts";

export function HeatmapScale({ color }: { color: string }): ReactElement {
  const low = `color-mix(in srgb, ${color} ${DENSITY_MIN * 100}%, transparent)`;
  return (
    <div
      aria-hidden="true"
      data-distill-heatmap-scale=""
      style={{
        alignSelf: "flex-end",
        width: 120,
        height: 8,
        borderRadius: 2,
        flex: "none",
        background: `linear-gradient(to right, ${low}, ${color})`,
        // a background is left out of a printed page unless asked for
        printColorAdjust: "exact",
        WebkitPrintColorAdjust: "exact",
      }}
    />
  );
}
