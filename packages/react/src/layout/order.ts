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

/**
 * `applyOrder` over the nodes that are drawn (`isDrawn`) only, written back into the slots of those
 * nodes. The others (hidden, empty, a page break) take no part: they stay at the place they are
 * written, whatever their own `order` says. The one rule of every container that shows its children
 * in `order` (grid, section, switch), on screen and in print, so they cannot disagree.
 */
export function orderInPlace(
  nodes: readonly BlockNode[],
  isDrawn: (node: BlockNode) => boolean,
  mode: EffectiveMode,
  tier: Tier,
): BlockNode[] {
  const ordered = applyOrder(nodes.filter(isDrawn), mode, tier);
  let next = 0;
  return nodes.map((node) => (isDrawn(node) ? ordered[next++]! : node));
}
