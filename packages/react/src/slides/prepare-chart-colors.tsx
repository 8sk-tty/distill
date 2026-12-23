// Ctrl+P prints every slide but leaves no time to read colours, and only the slide on screen has
// mounted its chart. So the deck prepares the light readings for the charts on the other slides.
import { drawnBlock } from "../renderer/replica.tsx";
import type { BlockNode } from "@8sk-tty/distill-schema";
import { useContext, useMemo, useState, type ReactNode } from "react";
import { THEME_COLORS, TONE_COLOR } from "../blocks/chart/colors.ts";
import { seriesColor, seriesColorCount } from "../blocks/chart/logic.ts";
import { rechartsAdapter } from "../blocks/chart/recharts-adapter.tsx";
import { ChartAdaptersContext, selectChartAdapter } from "../blocks/chart/registry.ts";
import { useChartColors } from "../blocks/chart/use-chart-colors.ts";
import { useRenderContext } from "../renderer/context.ts";
import { useInternals } from "../renderer/internals.ts";
import { resolveRootTheme } from "../theme/index.ts";

export const chartTypesIn = (node: BlockNode): string[] => {
  if (node.status !== "ok") return [];
  const block = drawnBlock(node.block);
  if (block.type !== "chart") return node.children.flatMap(chartTypesIn);
  const type = (block.props as { chartType?: unknown }).chartType;
  return typeof type === "string" ? [type] : [];
};

/** Renders nothing but a hidden probe, and only when a chart of the document needs colours read. */
export function PrepareChartColors(): ReactNode {
  const { document, palette } = useRenderContext();
  const adapters = useContext(ChartAdaptersContext);
  const types = useMemo(() => chartTypesIn(document.root), [document]);
  const resolved = types.some(
    (type) =>
      type === "heatmap" ||
      selectChartAdapter(adapters, rechartsAdapter, type)?.needsResolvedColor === true,
  );
  return resolved ? <Probe palette={palette} /> : null;
}

function Probe({ palette }: { palette: readonly string[] | undefined }): ReactNode {
  const themeInput = useInternals()?.themeInput;
  const [host, setHost] = useState<HTMLSpanElement | null>(null);
  const count = seriesColorCount(palette);
  const colors = [
    ...new Set([
      ...Array.from({ length: count }, (_, i) => seriesColor(i, count)),
      ...Object.values(THEME_COLORS).map((t) => t.color),
      ...Object.values(TONE_COLOR),
    ]),
  ];
  useChartColors({
    host,
    setting: themeInput && resolveRootTheme({ ...themeInput, target: "screen" }).colorScheme,
    print: false,
    snapshot: false,
    colors,
    themeKey: JSON.stringify([themeInput, palette]),
    printStyle: themeInput ? resolveRootTheme({ ...themeInput, target: "print" }).style : {},
    prepare: colors,
  });
  return <span ref={setHost} hidden />;
}
