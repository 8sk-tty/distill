import type { Layout } from "@8sk-tty/distill-schema";
import type { EffectiveMode, ResolveSpan, SpanWidth } from "../internal/contracts.ts";
import { resolveLayout } from "../internal/resolve-layout.ts";
import type { Tier } from "../types.ts";

type GridWidth = Extract<SpanWidth, { kind: "grid" }>;
type FlowWidth = Extract<SpanWidth, { kind: "flow" }>;

/**
 * Shared, frozen `SpanWidth` objects: `resolveSpan` and `widthFor` always return one of these, so the
 * same input gives the same object identity.
 */
const GRID_SPANS: readonly GridWidth[] = Array.from({ length: 13 }, (_, span) =>
  Object.freeze({ kind: "grid" as const, span }),
);
export const FLOW_FULL: FlowWidth = Object.freeze({
  kind: "flow" as const,
  width: "full" as const,
});
export const FLOW_HALF: FlowWidth = Object.freeze({
  kind: "flow" as const,
  width: "half" as const,
});

function gridSpan(span: number): GridWidth {
  // colSpan is 1-12 by schema; anything else (hand-built layouts) is clamped into the table.
  return GRID_SPANS[Math.min(12, Math.max(1, Math.trunc(span)))] as GridWidth;
}

/**
 * Design ch.9 table. Precedence (ADR 0002): narrow / medium overrides > mode overrides
 * (`layout.dashboard` / `layout.report`) > base `colSpan` > 12. This function does not read the
 * narrow / medium overrides: blocks get their width from `widthFor`; only the root, which has no
 * layout of its own, comes here. `layout.slides` is accepted but not applied.
 *
 * - print tier is always a flow (the print tree and `target="print"` ignore the viewport) and always
 *   uses `layout.report` (design ch.9 lists print under the report row), even with `mode="dashboard"`
 *   (decided by the orchestrator).
 * - report is a flow on screen too: colSpan 1-6 half, 7-12 full; narrow is one full column.
 * - dashboard: wide uses colSpan as is; medium maps 1-6 to 6 of 12 and 7-12 to 12; narrow is 12.
 */
export const resolveSpan: ResolveSpan = (layout, mode, tier) => {
  // print is the report row of the table (design ch.9): it uses layout.report whatever the mode prop is.
  const override =
    mode === "dashboard" && tier !== "print" ? layout?.dashboard?.colSpan : layout?.report?.colSpan;
  const span = override ?? layout?.colSpan ?? 12;
  const half = span <= 6;
  if (tier === "print") return half ? FLOW_HALF : FLOW_FULL;
  if (mode === "report") return tier === "narrow" || !half ? FLOW_FULL : FLOW_HALF;
  if (tier === "narrow") return gridSpan(12);
  if (tier === "medium") return gridSpan(half ? 6 : 12);
  return gridSpan(span);
};

/**
 * The width of a block with the narrow / medium `colSpan` override applied (`resolveLayout` holds the
 * precedence; print ignores the overrides). Always one of the shared objects above.
 */
export function widthFor(layout: Layout | undefined, mode: EffectiveMode, tier: Tier): SpanWidth {
  const { span } = resolveLayout(layout, mode, tier);
  if (mode === "report" || tier === "print") return span <= 6 ? FLOW_HALF : FLOW_FULL;
  return gridSpan(span);
}
