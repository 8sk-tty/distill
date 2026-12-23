// Ctrl+P prints every slide but leaves no time to read colours, and only the slide on screen has
// mounted its chart. So the deck prepares the light readings for the charts on the other slides.
import { drawnBlock } from "../renderer/replica.tsx";
import type { BlockNode } from "@8sk-tty/distill-schema";
import { useMemo, type ReactNode } from "react";
import { ChartColorProbe } from "../blocks/chart/color-probe.tsx";
import { useRenderContext } from "../renderer/context.ts";

export const chartTypesIn = (node: BlockNode): string[] => {
  if (node.status !== "ok") return [];
  const block = drawnBlock(node.block);
  if (block.type !== "chart") return node.children.flatMap(chartTypesIn);
  const type = (block.props as { chartType?: unknown }).chartType;
  return typeof type === "string" ? [type] : [];
};

/** The probe for the charts of the whole document. */
export function PrepareChartColors(): ReactNode {
  const { document } = useRenderContext();
  const types = useMemo(() => chartTypesIn(document.root), [document]);
  return <ChartColorProbe types={types} />;
}
