// The built-in chart adapter (docs/design/v1/m6.md 3.1). Its component stays the same before and after Recharts is
// read: it draws nothing until then (a Ctrl+P print gets a note instead), and the chart after (docs/design/v1/m10-rc7.md
// 2.1, 2.3).
import { useContext, useEffect } from "react";
import { ThrowsToBlockContext, useLazyPart, useLazyPartState } from "../../lazy/use-lazy-part.ts";
import type { ChartAdapter, ChartAdapterProps } from "./adapter.ts";
import { useStandIn } from "../../ready/index.tsx";
import { RenderContext } from "../../renderer/context.ts";
import { InternalsContext } from "../../renderer/internals.ts";
import { CHART_DRAWING, rechartsPart } from "./recharts-lazy.ts";
import { rechartsSupports } from "./registry.ts";

function LazyRechartsChart(props: ChartAdapterProps) {
  const { status } = useLazyPartState(rechartsPart);
  const snapshot = useContext(InternalsContext)?.dataPurpose === "snapshot";
  const messages = useContext(RenderContext)?.messages;
  // Ctrl+P cannot wait for a file. The block writes this note itself where its adapter is the built-in one; it cannot
  // know that a host's component draws the built-in chart.
  if (snapshot && status !== "loaded" && messages) {
    return <NotLoadedNote onSettled={props.onSettled} text={messages.chartPrintNotLoaded} />;
  }
  return <AskedChart {...props} />;
}

function NotLoadedNote({
  text,
  onSettled,
}: { text: string } & Pick<ChartAdapterProps, "onSettled">) {
  useStandIn(CHART_DRAWING, true);
  // The note is all this print gets, so the block must not wait for a chart (as for the block's own note, logic.ts).
  useEffect(() => onSettled("success"), [onSettled]);
  return <p className="ds:m-0 ds:text-sm ds:text-muted-fg">{text}</p>;
}

function AskedChart(props: ChartAdapterProps) {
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
