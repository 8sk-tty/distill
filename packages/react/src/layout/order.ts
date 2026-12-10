import type { BlockNode } from "@8sk-tty/distill-schema";
import type { EffectiveMode } from "../internal/contracts.ts";
import { resolveLayout } from "../internal/resolve-layout.ts";
import type { Tier } from "../types.ts";

/**
 * `order` (mode override, or the narrow / medium one on screen): blocks without it keep their slot;
 * blocks with it are sorted among the slots those blocks occupy, ties in document order. The result
 * is the DOM order, so it is also the reading and focus order (CSS `order` is never used).
 */
export function applyOrder(
  nodes: readonly BlockNode[],
  mode: EffectiveMode,
  tier: Tier,
): BlockNode[] {
  const entries = nodes.map((node) => ({
    node,
    order: node.status === "ok" ? resolveLayout(node.block.layout, mode, tier).order : undefined,
  }));
  const sorted = entries
    .flatMap(({ node, order }) => (order === undefined ? [] : [{ node, order }]))
    .sort((a, b) => a.order - b.order);
  let next = 0;
  return entries.map(({ node, order }) => (order === undefined ? node : sorted[next++]!.node));
}
