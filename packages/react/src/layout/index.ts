// STUB (stage 0). Owner from stage 1: T1.2. Keep the exported signatures.
import type { PairForReport, ResolveSpan } from "../internal/contracts.ts";
import type { Tier } from "../types.ts";

export const resolveSpan: ResolveSpan = (layout, mode, tier) => {
  if (mode === "report" || tier === "print") return { kind: "flow", width: "full" };
  return { kind: "grid", span: layout?.colSpan ?? 12 };
};

export const pairForReport: PairForReport = (items) => items.map((i) => [i.item] as const);

/** Tier of the renderer box. Stub: always "wide" on screen. */
export function useTier(_ref: { current: HTMLElement | null }, target: "screen" | "print"): Tier {
  return target === "print" ? "print" : "wide";
}

import type { VisibleNodes } from "../internal/contracts.ts";

/** R3: blocks hidden for the mode are dropped; invalid nodes stay (they show a fallback). */
export const visibleNodes: VisibleNodes = (nodes, mode) =>
  nodes.filter((n) => n.status === "invalid" || !n.block.visibility || n.block.visibility.includes(mode));
