/**
 * The stack container (ADR 0002 D-1): children in one column, or in one row of equal widths that
 * turns into a column at the narrow tier. Children's `colSpan` is ignored.
 *
 * ONE element tree in every layout (only inline styles change), so screen → print never remounts
 * the descendants.
 */
import { drawnBlock } from "../renderer/replica.tsx";
import type { BlockNode } from "@8sk-tty/distill-schema";
import { useContext, type CSSProperties } from "react";
import type { ContainerComponentProps, SpanWidth } from "../internal/contracts.ts";
import { CONTENT_WIDTH_PX, HALF_WIDTH_PX } from "../internal/geometry.ts";
import { PrintColumnWidth } from "../internal/print-width.ts";
import { FLOW_HALF, resolveSpan } from "../layout/span.ts";
import { useRenderContext } from "../renderer/context.ts";
import { useBlockEnvironment } from "../renderer/environment.ts";
import { isPageBreak, rendersNothing } from "./switch-logic.ts";

export interface StackProps {
  direction?: "vertical" | "horizontal";
  gap?: "none" | "sm" | "md" | "lg";
  align?: "start" | "center" | "end" | "stretch";
}

const GAP_PX = { none: 0, sm: 8, md: 16, lg: 24 } as const;
/** The drawn gap follows `--ds-grid-gap`; `GAP_PX` is what the print width estimates above assume. */
const GAP_CSS = {
  none: 0,
  sm: "calc(var(--ds-grid-gap) * 0.5)",
  md: "var(--ds-grid-gap)",
  lg: "calc(var(--ds-grid-gap) * 1.5)",
} as const;
const ALIGN = {
  start: "flex-start",
  center: "center",
  end: "flex-end",
  stretch: "stretch",
} as const;

/**
 * The width each of `count` children gets in a row. `resolveSpan` returns shared objects. On printed
 * slides (`exact`) the share is not rounded to a column: charts are drawn that many pixels wide.
 */
function rowWidth(own: SpanWidth, count: number, exact: boolean): SpanWidth {
  if (count < 2) return own;
  if (own.kind === "flow") return FLOW_HALF;
  if (exact) return { kind: "grid", span: own.span / count };
  const colSpan = Math.max(1, Math.floor(own.span / count));
  return resolveSpan({ colSpan }, "dashboard", "wide");
}

/** Only text has a width of its own; anything else collapses unless it is given the whole column. */
function hasIntrinsicWidth(node: BlockNode): boolean {
  return node.status !== "ok" || node.block.type === "markdown" || node.block.type === "insight";
}

export function containsChart(node: BlockNode): boolean {
  return (
    node.status === "ok" &&
    (drawnBlock(node.block).type === "chart" || node.children.some(containsChart))
  );
}

/** The printed width of a row's columns; `inherited` is what an outer stack left, when it narrowed this one. */
function printColumn(own: SpanWidth, count: number, gap: number, inherited: number | undefined) {
  if (count < 2) return inherited;
  const half = own.kind === "flow" ? own.width === "half" : own.span <= 6;
  const available = half ? HALF_WIDTH_PX : CONTENT_WIDTH_PX;
  return Math.floor((Math.min(available, inherited ?? available) - gap * (count - 1)) / count);
}

/**
 * Print charts have a fixed pixel size, `half` being the smallest. In a column narrower than that,
 * the content is laid out at the half width and zoomed down to fit.
 */
function printFit(own: SpanWidth, count: number, gap: number): CSSProperties | undefined {
  const half = own.kind === "flow" ? own.width === "half" : own.span <= 6;
  const available = half ? HALF_WIDTH_PX : CONTENT_WIDTH_PX;
  const column = Math.floor((available - gap * (count - 1)) / count);
  if (count < 2 || column >= HALF_WIDTH_PX) return undefined;
  return { width: HALF_WIDTH_PX, zoom: column / HALF_WIDTH_PX };
}

export function Stack({
  block,
  childNodes,
  renderChild,
}: ContainerComponentProps<StackProps | undefined>) {
  const ctx = useRenderContext();
  const { width } = useBlockEnvironment();
  const inherited = useContext(PrintColumnWidth);
  const isFlow = ctx.mode === "report" || ctx.tier === "print";
  const { direction = "vertical", gap = "md", align = "stretch" } = block.props ?? {};
  // A horizontal stack draws no page break, also when the narrow tier shows it as a column: print
  // breaks before the whole row. In print a break lives on a block, so it takes no slot in any stack.
  const shown = childNodes.filter(
    (node) =>
      !(isPageBreak(node) && (direction === "horizontal" || ctx.target === "print")) &&
      !rendersNothing(node, ctx.mode, isFlow, ctx.tier, ctx.state.filters),
  );
  // Page breaks alone are not content (`rendersNothing`).
  if (shown.every(isPageBreak)) return null;

  const row = direction === "horizontal" && ctx.tier !== "narrow";
  const exact = ctx.mode === "slides" && ctx.target === "print";
  const childWidth = row ? rowWidth(width, shown.length, exact) : width;
  const fit =
    row && ctx.target === "print" && ctx.mode !== "slides"
      ? printFit(width, shown.length, GAP_PX[gap])
      : undefined;
  const printed = ctx.target === "print" && ctx.mode !== "slides";
  // What a table in a child may take on paper: a column of a row, else what this stack was left.
  const column = !printed
    ? undefined
    : row
      ? printColumn(width, shown.length, GAP_PX[gap], inherited)
      : inherited;

  return (
    <div
      style={{
        display: "flex",
        flexDirection: row ? "row" : "column",
        flexWrap: "nowrap",
        gap: GAP_CSS[gap],
        alignItems: ALIGN[align],
        minWidth: 0,
      }}
    >
      {shown.map((node) => (
        <div
          key={node.path}
          style={
            row
              ? { flex: "1 1 0", minWidth: 0 }
              : {
                  minWidth: 0,
                  maxWidth: "100%",
                  width: align === "stretch" || hasIntrinsicWidth(node) ? undefined : "100%",
                }
          }
        >
          <div style={fit && containsChart(node) ? fit : undefined}>
            {/* A zoomed column is laid out at the half width. Always mounted: only the value changes. */}
            <PrintColumnWidth.Provider value={fit && containsChart(node) ? HALF_WIDTH_PX : column}>
              {renderChild(node, childWidth)}
            </PrintColumnWidth.Provider>
          </div>
        </div>
      ))}
    </div>
  );
}
