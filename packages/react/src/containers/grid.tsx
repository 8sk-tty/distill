import type { CSSProperties } from "react";
import type { ContainerComponentProps } from "../internal/contracts.ts";
import { PAIR_GAP_PX } from "../internal/geometry.ts";
import { planGrid } from "../layout/plan.ts";
import { hasExtent, nestedWidth } from "../layout/span.ts";
import { useRenderContext } from "../renderer/context.ts";
import { useBlockEnvironment } from "../renderer/environment.ts";
import { startsPage } from "./section-breaks.ts";
import { isPageBreak } from "./switch-logic.ts";

/**
 * The extra style of a cell on the dashboard at medium / wide (`scales`; m3.md 3.16): `grid-row: span N`
 * for `rowSpan`, and `minHeight` as the cell's minimum height plus `--ds-block-min-height` (set here, on
 * the cell, and nowhere else; no block or stylesheet reads it yet, so today only the cell's own
 * `min-height` has an effect). Every cell of such a grid writes the variable (`0px` without a value),
 * because a custom property inherits and a nested block must not take its parent's. A cell that is taller than its content
 * becomes a one-track grid so the block frame inside stretches to the cell's height (the frame is a flex
 * column whose content area grows). Nothing is written when `scales` is false: report, narrow and print
 * (all three paths) are not touched, and there is no data attribute for either value.
 */
function extentStyle(scales: boolean, rowSpan: number, minHeight: number): CSSProperties {
  if (!scales) return {};
  const taller = rowSpan > 1 || minHeight > 0;
  return {
    ...(rowSpan > 1 ? { gridRow: `span ${rowSpan}` } : {}),
    ...(minHeight > 0 ? { minHeight: `${minHeight}px` } : {}),
    ...(taller ? { display: "grid", gridTemplateColumns: "minmax(0, 1fr)" } : {}),
    ["--ds-block-min-height" as string]: `${minHeight}px`,
  };
}

/**
 * Grid container (design ch.3). ONE element tree in every layout: a single grid container with one keyed
 * cell per child; only inline style values change between layouts, so a layout change (screen -> print on
 * Ctrl+P) never remounts the descendants.
 * - Screen: 12 columns, a cell spans its `colSpan` (after the tier table).
 * - Report flow (print, and report on screen): 2 columns, a half cell spans 1 and a full cell spans 2, so
 *   auto placement pairs halves front to back, a full block sits alone and an odd half stays on the left.
 * - A grid that is itself half width (flow) has 1 column: its children are one per row.
 * - Print, every cell full width: nothing to pair, so the container is a flex column of the same cells (same gap,
 *   same order), not a grid. A pair keeps the grid. See the comment on `display` below.
 * Everything that decides GEOMETRY is inline, so the layout does not depend on which utilities the CSS
 * build emits; `ds:` classes are for cosmetics only. `minWidth: 0` on every cell keeps wide children
 * (tables, charts) from pushing the page sideways.
 */
export function Grid({
  childNodes,
  renderChild,
}: ContainerComponentProps<{ columns?: 12 } | undefined>) {
  const ctx = useRenderContext();
  const env = useBlockEnvironment();
  const plan = planGrid(childNodes, ctx.mode, ctx.tier, env.width, ctx.state.filters);
  const scales = hasExtent(ctx.mode, ctx.tier);
  // Page breaks alone are not content (`rendersNothing`).
  if (plan.cells.every(({ node }) => isPageBreak(node))) return null;
  // In print a grid whose every cell is full width has nothing to pair: it is a plain column of blocks. A flex
  // column fragments like the block flow the print CSS relies on to keep a heading with what follows it; a grid
  // does not (`styles/print/base.css`). A grid that pairs halves stays a grid.
  const column = ctx.target === "print" && plan.cells.every(({ span }) => span >= plan.columns);
  return (
    <div
      style={
        column
          ? { display: "flex", flexDirection: "column", gap: PAIR_GAP_PX, minWidth: 0 }
          : {
              display: "grid",
              gridTemplateColumns: `repeat(${plan.columns}, minmax(0, 1fr))`,
              gap: PAIR_GAP_PX,
              minWidth: 0,
            }
      }
    >
      {plan.cells.map(({ node, width, span, rowSpan, minHeight }) =>
        // In print a page break lives on the block after it; a cell of its own would only add a gap.
        ctx.target === "print" && isPageBreak(node) ? null : (
          <div
            key={node.path}
            style={{
              // A block that starts a page starts a row too, never the second half of the one before.
              gridColumn: startsPage(ctx, node.path) ? `1 / span ${span}` : `span ${span}`,
              minWidth: 0,
              ...extentStyle(scales, rowSpan, minHeight),
            }}
          >
            {renderChild(node, nestedWidth(env.width, width, ctx.mode, ctx.target))}
          </div>
        ),
      )}
    </div>
  );
}
