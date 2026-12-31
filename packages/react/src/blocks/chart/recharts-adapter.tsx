// The built-in chart adapter (docs/design/v1/m6.md 3.1). Its component stays the same before and after Recharts is
// read: it draws nothing until then, and the chart after (docs/design/v1/m10-rc7.md 2.1).
import { useContext, useEffect } from "react";
import { ThrowsToBlockContext, useLazyPart } from "../../lazy/use-lazy-part.ts";
import type { ChartAdapter, ChartAdapterProps } from "./adapter.ts";
import { useStandIn } from "../../ready/index.tsx";
import { CHART_DRAWING, rechartsPart } from "./recharts-lazy.ts";
import { rechartsSupports } from "./registry.ts";

function LazyRechartsChart(props: ChartAdapterProps) {
  const state = useLazyPart(rechartsPart);
  const inBlock = useContext(ThrowsToBlockContext);
  const { onSettled } = props;
  const failed = state.status === "failed";
  // This chart's own block is pending until it is drawn, so it is what times out.
  useStandIn(CHART_DRAWING, true, state.status !== "loaded" && !failed);
  // Outside a chart block nothing would catch a throw before the host's app does.
  useEffect(() => {
    if (failed && !inBlock) onSettled("error");
  }, [failed, inBlock, onSettled]);
  if (state.status === "loaded") return <state.part {...props} />;
  if (state.status === "failed" && inBlock) throw state.error;
  return null;
}

export const rechartsAdapter: ChartAdapter = {
  name: "recharts",
  supports: rechartsSupports,
  // Heatmap and funnel have no place for a reference line or an annotation.
  supportsOption: (name, chartType) =>
    (chartType !== "heatmap" && chartType !== "funnel") ||
    (name !== "referenceLines" && name !== "annotations"),
  component: LazyRechartsChart,
};
