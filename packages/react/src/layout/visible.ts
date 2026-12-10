import type { VisibleNodes } from "../internal/contracts.ts";

/**
 * R3: blocks hidden for the mode, or by the tier's `hidden` override, are dropped; invalid nodes
 * stay (they show a fallback).
 */
export const visibleNodes: VisibleNodes = (nodes, mode, tier) =>
  nodes.filter((n) => {
    if (n.status === "invalid") return true;
    const { visibility, layout } = n.block;
    if (visibility && !visibility.includes(mode)) return false;
    return !((tier === "narrow" || tier === "medium") && layout?.[tier]?.hidden);
  });
