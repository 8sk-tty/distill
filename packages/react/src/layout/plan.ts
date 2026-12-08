import type { BlockNode } from "@8sk-tty/distill-schema";
import type { EffectiveMode, SpanWidth } from "../internal/contracts.ts";
import type { Tier } from "../types.ts";
import { pairForReport } from "./pair.ts";
import { resolveSpan } from "./span.ts";

type GridWidth = Extract<SpanWidth, { kind: "grid" }>;
type FlowWidth = Extract<SpanWidth, { kind: "flow" }>;

export type GridPlan =
  | { kind: "grid"; cells: { node: BlockNode; width: GridWidth }[] }
  | { kind: "flow"; rows: { node: BlockNode; width: FlowWidth }[][] };

/**
 * How a grid places its (already visible) children: a 12-column grid on screen, or the report flow
 * (print, and report on screen) where halves pair up. Invalid nodes have no layout: full width.
 */
export function planGrid(nodes: readonly BlockNode[], mode: EffectiveMode, tier: Tier): GridPlan {
  const placed = nodes.map((node) => ({ node, width: resolveSpan(node.status === "ok" ? node.block.layout : undefined, mode, tier) }));
  if (mode === "report" || tier === "print") {
    const flowItems = placed.flatMap((p) => (p.width.kind === "flow" ? [{ item: { node: p.node, width: p.width }, width: p.width.width }] : []));
    return { kind: "flow", rows: pairForReport(flowItems).map((row) => [...row]) };
  }
  return { kind: "grid", cells: placed.flatMap((p) => (p.width.kind === "grid" ? [{ node: p.node, width: p.width }] : [])) };
}
