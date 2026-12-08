import type { BlockNode } from "@8sk-tty/distill-schema";
import type { EffectiveMode, SpanWidth } from "../internal/contracts.ts";
import type { Tier } from "../types.ts";
import { pairForReport } from "./pair.ts";
import { FLOW_HALF, resolveSpan } from "./span.ts";

type GridWidth = Extract<SpanWidth, { kind: "grid" }>;
type FlowWidth = Extract<SpanWidth, { kind: "flow" }>;

export type GridPlan =
  | { kind: "grid"; cells: { node: BlockNode; width: GridWidth }[] }
  /** `stacked`: the grid itself is half width, so its children sit one per row (no pairing). */
  | { kind: "flow"; stacked: boolean; rows: { node: BlockNode; width: FlowWidth }[][] };

/**
 * How a grid places its (already visible) children: a 12-column grid on screen, or the report flow
 * (print, and report on screen) where halves pair up. Invalid nodes have no layout: full width.
 *
 * In the flow a container never hands out more than it has: a grid that is itself half width
 * (`ownWidth` is flow half) gives every child flow half, one per row, with no pairing. The widths are the
 * shared constants of `resolveSpan`, so identity is stable across renders.
 */
export function planGrid(nodes: readonly BlockNode[], mode: EffectiveMode, tier: Tier, ownWidth?: SpanWidth): GridPlan {
  if (mode === "report" || tier === "print") {
    if (ownWidth?.kind === "flow" && ownWidth.width === "half") {
      return { kind: "flow", stacked: true, rows: nodes.map((node) => [{ node, width: FLOW_HALF }]) };
    }
    const flowItems = nodes.flatMap((node) => {
      const width = resolveSpan(node.status === "ok" ? node.block.layout : undefined, mode, tier);
      return width.kind === "flow" ? [{ item: { node, width }, width: width.width }] : [];
    });
    return { kind: "flow", stacked: false, rows: pairForReport(flowItems).map((row) => [...row]) };
  }
  const cells = nodes.flatMap((node) => {
    const width = resolveSpan(node.status === "ok" ? node.block.layout : undefined, mode, tier);
    return width.kind === "grid" ? [{ node, width }] : [];
  });
  return { kind: "grid", cells };
}
