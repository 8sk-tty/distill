import type { VisibleNodes } from "../internal/contracts.ts";

/** R3: blocks hidden for the mode are dropped; invalid nodes stay (they show a fallback). */
export const visibleNodes: VisibleNodes = (nodes, mode) =>
  nodes.filter(
    (n) => n.status === "invalid" || !n.block.visibility || n.block.visibility.includes(mode),
  );
