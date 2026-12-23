import type { BlockNode, FilterState } from "@8sk-tty/distill-schema";
import { holdsPageBreak, isPageBreak, rendersNothing } from "../containers/switch-logic.ts";
import type { EffectiveMode, SpanWidth } from "../internal/contracts.ts";
import type { Tier } from "../types.ts";
import { applyOrder, orderInPlace } from "./order.ts";
import { pairForReport } from "./pair.ts";
import {
  type CellExtent,
  extentFor,
  FLOW_FULL,
  FLOW_HALF,
  widthFor,
  isFlowLayout,
} from "./span.ts";

type GridWidth = Extract<SpanWidth, { kind: "grid" }>;
type FlowWidth = Extract<SpanWidth, { kind: "flow" }>;

/**
 * One child of the grid: `span` is its column span inside the container's `columns`. `rowSpan` and
 * `minHeight` are `1` and `0` everywhere but the dashboard on screen at medium / wide (`extentFor`).
 */
export interface GridCell<W extends SpanWidth = SpanWidth> extends CellExtent {
  node: BlockNode;
  width: W;
  span: number;
}

/**
 * The same flat `cells` list (one keyed element per node, in order) serves every layout, so the DOM tree
 * keeps its shape when the layout changes (screen -> print on Ctrl+P): only inline style values differ.
 * - grid: 12 columns, span = colSpan after the tier table.
 * - flow: 2 columns, a half cell spans 1 and a full cell spans 2; CSS auto placement then equals
 *   `rows` (a full cell breaks a pair, an odd half stays on the left). `rows` is the same plan as pairs.
 * - flow + `stacked`: the grid is itself half width, so there is 1 column and a cell per row.
 */
export type GridPlan =
  | { kind: "grid"; columns: 12; cells: GridCell<GridWidth>[] }
  | {
      kind: "flow";
      stacked: boolean;
      columns: 1 | 2;
      cells: GridCell<FlowWidth>[];
      rows: GridCell<FlowWidth>[][];
    };

const layoutOf = (node: BlockNode) => (node.status === "ok" ? node.block.layout : undefined);

/**
 * The children a grid or a section body shows, in the order it shows them: those that render nothing
 * in this output at this tier and filter state (`rendersNothing`: hidden, or a container with nothing to show,
 * recursively) are dropped, then the rest are put in `order` (`applyOrder`).
 */
export function shownInOrder(
  nodes: readonly BlockNode[],
  mode: EffectiveMode,
  tier: Tier,
  values?: FilterState,
): BlockNode[] {
  const isStatic = mode === "report" || tier === "print";
  return applyOrder(
    nodes.filter((node) => !rendersNothing(node, mode, isStatic, tier, values)),
    mode,
    tier,
  );
}

/**
 * `shownInOrder` plus, in the flow and on slides, the containers that show nothing but hold a page break. The page
 * break calculation walks this list. Such a container moves nothing: its own `order` is ignored, and
 * it comes after as many shown blocks as are written before it (`orderInPlace`, the rule a switch
 * uses too). What is shown is decided by the output (`isFlow`), whereas a switch decides it by the
 * screen of its mode (`switchSequence`), so a node drawn only on a dashboard screen takes a slot in
 * a switch and none here.
 */
export function orderWithBreaks(
  nodes: readonly BlockNode[],
  mode: EffectiveMode,
  tier: Tier,
  values?: FilterState,
): BlockNode[] {
  const isStatic = mode === "report" || tier === "print";
  // Slides need the breaks on screen too: the slide planner starts a new slide at each.
  if (!isStatic && mode !== "slides") return shownInOrder(nodes, mode, tier, values);
  const isShown = (node: BlockNode) => !rendersNothing(node, mode, isStatic, tier, values);
  return orderInPlace(nodes, isShown, mode, tier).filter(
    (node) => isShown(node) || holdsPageBreak(node, mode, tier, values),
  );
}

/**
 * How a grid places its children (already filtered for the mode): a 12-column grid on screen, or the
 * report flow (`isFlowLayout`) where halves pair up. Invalid nodes have no layout: full width.
 * Only the nodes of `shownInOrder` get a cell, so a dropped one neither leaves an empty slot nor shifts
 * the pairs; the order applies before halves are paired. A `page_break` is full width in the flow
 * whatever its `colSpan` says, so it ends a pair.
 *
 * In the flow a container never hands out more than it has: a grid that is itself half width
 * (`ownWidth` is flow half) gives every child flow half, one per row, with no pairing. The widths are the
 * shared constants of `widthFor`, so identity is stable across renders.
 */
export function planGrid(
  nodes: readonly BlockNode[],
  mode: EffectiveMode,
  tier: Tier,
  ownWidth?: SpanWidth,
  values?: FilterState,
): GridPlan {
  const isFlow = isFlowLayout(mode, tier);
  const shown = shownInOrder(nodes, mode, tier, values);
  if (isFlow) {
    if (ownWidth?.kind === "flow" && ownWidth.width === "half") {
      const cells = shown.map((node): GridCell<FlowWidth> => ({
        node,
        width: FLOW_HALF,
        span: 1,
        rowSpan: 1,
        minHeight: 0,
      }));
      return { kind: "flow", stacked: true, columns: 1, cells, rows: cells.map((c) => [c]) };
    }
    const cells = shown.flatMap((node): GridCell<FlowWidth>[] => {
      const width = isPageBreak(node) ? FLOW_FULL : widthFor(layoutOf(node), mode, tier);
      return width.kind === "flow"
        ? [{ node, width, span: width.width === "half" ? 1 : 2, rowSpan: 1, minHeight: 0 }]
        : [];
    });
    const rows = pairForReport(cells.map((cell) => ({ item: cell, width: cell.width.width }))).map(
      (row) => [...row],
    );
    return { kind: "flow", stacked: false, columns: 2, cells, rows };
  }
  const cells = shown.flatMap((node): GridCell<GridWidth>[] => {
    const width = widthFor(layoutOf(node), mode, tier);
    return width.kind === "grid"
      ? [{ node, width, span: width.span, ...extentFor(layoutOf(node), mode, tier) }]
      : [];
  });
  return { kind: "grid", columns: 12, cells };
}
