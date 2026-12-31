// Whether a document draws a chart with the built-in adapter (docs/design/v1/m10-rc7.md 2.2).
import type { BlockNode, FilterState, Mode } from "@8sk-tty/distill-schema";
import { visibleNodes } from "../../layout/visible.ts";
import type { ChartAdapter } from "./adapter.ts";
import { rechartsAdapter } from "./recharts-adapter.tsx";
import { selectChartAdapter } from "./registry.ts";

/**
 * Looks at the whole document, not at what is mounted: closed sections, tabs that are not selected, repeats off the
 * screen and other slides count, and so does what only the width of the screen hides. All of it can be on paper when
 * the reader prints after `onReady`.
 */
export function needsRecharts(
  root: BlockNode,
  mode: Mode,
  filters: FilterState | undefined,
  adapters: readonly ChartAdapter[],
): boolean {
  const builtIn = (chartType: string) =>
    selectChartAdapter(adapters, rechartsAdapter, chartType)?.component ===
    rechartsAdapter.component;
  const among = (nodes: readonly BlockNode[], shown: Mode): boolean =>
    visibleNodes(nodes, shown, undefined, filters).some((node) => {
      if (node.status !== "ok") return false;
      const block = node.block.type === "repeat" ? node.block.props.template : node.block;
      if (block.type === "chart" && builtIn(block.props.chartType)) return true;
      return among(node.children, shown);
    });
  // A dashboard is printed as a report, which can show other blocks.
  return among([root], mode) || (mode === "dashboard" && among([root], "report"));
}
