import type { Layout } from "@8sk-tty/distill-schema";
import type { EffectiveMode, ResolveSpan, SpanWidth } from "../internal/contracts.ts";
import { resolveLayout } from "../internal/resolve-layout.ts";
import type { Target, Tier } from "../types.ts";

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
 * Whether blocks are laid out as the report flow (halves pair up) instead of the 12-column grid.
 * Not the same question as "is the output static" (`isStaticOutput`): a printed slide is static and
 * still a grid.
 */
export function isFlowLayout(mode: EffectiveMode, tier: Tier): boolean {
  return mode === "report" || (tier === "print" && mode !== "slides");
}

/**
 * Design ch.9 table. Precedence (ADR 0002): narrow / medium overrides > mode overrides
 * (`layout.dashboard` / `layout.report`) > base `colSpan` > 12. This function does not read the
 * narrow / medium overrides: blocks get their width from `widthFor`; only the root, which has no
 * layout of its own, comes here.
 *
 * - print tier is always a flow (the print tree and `target="print"` ignore the viewport) and always
 *   uses `layout.report` (design ch.9 lists print under the report row), even with `mode="dashboard"`
 *   (decided by the orchestrator). Slides are the exception: see below.
 * - report is a flow on screen too: colSpan 1-6 half, 7-12 full; narrow is one full column.
 * - slides: a grid at every tier, `layout.slides.colSpan` over the base colSpan.
 * - dashboard: wide uses colSpan as is; medium maps 1-6 to 6 of 12 and 7-12 to 12; narrow is 12.
 */
export const resolveSpan: ResolveSpan = (layout, mode, tier) => {
  if (mode === "slides") return gridSpan(layout?.slides?.colSpan ?? layout?.colSpan ?? 12);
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
  if (isFlowLayout(mode, tier)) return span <= 6 ? FLOW_HALF : FLOW_FULL;
  return gridSpan(span);
}

/** How tall a grid cell is (m3.md 3.16): `rowSpan` rows, and at least `minHeight` px. */
export interface CellExtent {
  rowSpan: number;
  minHeight: number;
}

const NO_EXTENT: CellExtent = Object.freeze({ rowSpan: 1, minHeight: 0 });

const wholeIn = (value: unknown, min: number, max: number, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.trunc(value)))
    : fallback;

/** True where `rowSpan` / `minHeight` apply: the dashboard on screen at medium and wide widths. */
export const hasExtent = (mode: EffectiveMode, tier: Tier): boolean =>
  mode === "dashboard" && (tier === "wide" || tier === "medium");

/**
 * `layout.rowSpan` (integer 1-6, default 1) and `layout.minHeight` (integer 0-1200 px, default 0) of a
 * block, for the dashboard on screen at medium / wide only. Report, narrow and every print path ignore
 * them (the print tier is a flow whatever the mode prop says), so they get `rowSpan 1, minHeight 0`.
 * A hand-built value outside the schema's range is clamped, never trusted.
 */
export function extentFor(layout: Layout | undefined, mode: EffectiveMode, tier: Tier): CellExtent {
  if (!hasExtent(mode, tier)) return NO_EXTENT;
  const { rowSpan, minHeight } = resolveLayout(layout, mode, tier);
  return { rowSpan: wholeIn(rowSpan, 1, 6, 1), minHeight: wholeIn(minHeight, 0, 1200, 0) };
}

/**
 * The width a grid gives a cell's content. A span is a share of the grid it is in, so on printed
 * slides, where a chart is drawn that many pixels wide, a grid inside a cell takes its share of
 * the cell. The share can be a fraction of a column: rounding it would draw the chart far narrower
 * than its cell.
 */
export function nestedWidth(
  parent: SpanWidth,
  child: SpanWidth,
  mode: EffectiveMode,
  target: Target,
): SpanWidth {
  if (mode !== "slides" || target !== "print" || parent.kind !== "grid" || child.kind !== "grid")
    return child;
  return { kind: "grid", span: (parent.span * child.span) / 12 };
}
