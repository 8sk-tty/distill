import type { BlockNode } from "@8sk-tty/distill-schema";
import { rendersNothing } from "../containers/switch-logic.ts";
import type { EffectiveMode, SpanWidth } from "../internal/contracts.ts";
import { resolveLayout } from "../internal/resolve-layout.ts";
import type { Tier } from "../types.ts";
import { applyOrder } from "./order.ts";
import { pairForReport } from "./pair.ts";
import { FLOW_HALF, widthFor } from "./span.ts";

type GridWidth = Extract<SpanWidth, { kind: "grid" }>;
type FlowWidth = Extract<SpanWidth, { kind: "flow" }>;

/** One child of the grid: `span` is its column span inside the container's `columns`. */
export interface GridCell<W extends SpanWidth = SpanWidth> {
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
 * How a grid places its children (already filtered for the mode): a 12-column grid on screen, or the
 * report flow (print, and report on screen) where halves pair up. Invalid nodes have no layout: full width.
 * A node hidden at this tier, or one that renders nothing in this output (`rendersNothing`: a nested
 * grid / switch with nothing to show, recursively), is dropped first, so it neither leaves an empty slot
 * nor shifts the pairs. The rest are then put in `order` (`applyOrder`), before halves are paired.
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
): GridPlan {
  const isFlow = mode === "report" || tier === "print";
  const shown = applyOrder(
    nodes.filter(
      (node) =>
        !resolveLayout(layoutOf(node), mode, tier).hidden && !rendersNothing(node, mode, isFlow),
    ),
    mode,
    tier,
  );
  if (isFlow) {
    if (ownWidth?.kind === "flow" && ownWidth.width === "half") {
      const cells = shown.map((node): GridCell<FlowWidth> => ({ node, width: FLOW_HALF, span: 1 }));
      return { kind: "flow", stacked: true, columns: 1, cells, rows: cells.map((c) => [c]) };
    }
    const cells = shown.flatMap((node): GridCell<FlowWidth>[] => {
      const width = widthFor(layoutOf(node), mode, tier);
      return width.kind === "flow" ? [{ node, width, span: width.width === "half" ? 1 : 2 }] : [];
    });
    const rows = pairForReport(cells.map((cell) => ({ item: cell, width: cell.width.width }))).map(
      (row) => [...row],
    );
    return { kind: "flow", stacked: false, columns: 2, cells, rows };
  }
  const cells = shown.flatMap((node): GridCell<GridWidth>[] => {
    const width = widthFor(layoutOf(node), mode, tier);
    return width.kind === "grid" ? [{ node, width, span: width.span }] : [];
  });
  return { kind: "grid", columns: 12, cells };
}
