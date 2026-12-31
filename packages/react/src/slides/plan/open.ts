// Lays out again a row that does not fit one slide (m10-rc2.md §4.2): side-by-side cells take a row
// each, and a container gives its own rows. One level at a time, from the outside in, so it ends.
import { highest } from "./extrema.ts";
import type { OkBlockNode } from "@8sk-tty/distill-schema";
import { CONTENT_HEIGHT_PX, CONTENT_WIDTH_PX, GAP_PX } from "./constants.ts";
import {
  addFooters,
  cellNotes,
  cellOf,
  controlsHeight,
  factsOf,
  fitReplicaTables,
  flatten,
  footersHeight,
  headingsHeight,
  repeatLayout,
  rowHeight,
  Rows,
  splittable,
  type Cell,
  type Context,
  type Row,
} from "./rows.ts";
import { stackGap } from "./heights.ts";
import { isDrawn, isHorizontal } from "./tree.ts";

/**
 * Whether a row of one cell fits one slide as it is, its headings and notes included and its replica
 * tables cut if need be, and by how much it is cut if it does not. A table, and a repeat of several
 * replica rows, is divided over slides: only a replica row higher than a slide is cut.
 */
function fit(row: Row, ctx: Context): { fits: boolean; cut: number } {
  const probe = { ...ctx, replicaHeights: undefined, replicaRows: undefined };
  const cell = row.cells[0]!;
  const divided = splittable(row, probe);
  const drawn = divided ? probe : fitReplicaTables(row, CONTENT_HEIGHT_PX, probe).ctx;
  const over = rowHeight(row, drawn).total - CONTENT_HEIGHT_PX;
  if (over <= 0) return { fits: true, cut: 0 };
  if (!divided) return { fits: false, cut: over };
  if (factsOf(cell.node, probe)) return { fits: false, cut: 0 };
  const layout = repeatLayout(cell.node, cell.width, probe)!;
  // The headings are on the first part; the notes under the cell are on the last.
  const above = headingsHeight(row.headings, probe);
  const below = cellNotes(cell.footers, cell.width) + footersHeight(row.footers);
  const around = controlsHeight(cell.switches) + layout.head + layout.notes;
  const parts = layout.rows.map(
    (height, i) =>
      height + (i === 0 ? above : 0) + (i === layout.rows.length - 1 ? layout.omitted + below : 0),
  );
  const tallest = around + highest(parts);
  return { fits: false, cut: Math.max(0, tallest - CONTENT_HEIGHT_PX) };
}

/**
 * A row of one cell at the width it takes alone: its own where the row fits (an image gets higher when
 * widened), else the full one unless that cuts more.
 */
function widened(row: Row, ctx: Context): Row {
  const own = { ...row, cells: [{ ...row.cells[0]!, x: 0 }] };
  const now = fit(own, ctx);
  if (now.fits) return own;
  const full = { ...own, cells: [{ ...own.cells[0]!, width: CONTENT_WIDTH_PX }] };
  return fit(full, ctx).cut > now.cut ? own : full;
}

/** Each cell on a row of its own: the headings above the first, the notes under the last. */
const apart = (row: Row, ctx: Context): Row[] =>
  row.cells.map((cell, i) =>
    widened(
      {
        cells: [cell],
        headings: i === 0 ? row.headings : [],
        footers: i === row.cells.length - 1 ? row.footers : [],
        gap: i === 0 ? row.gap : GAP_PX,
        breakBefore: i === 0 && row.breakBefore,
      },
      ctx,
    ),
  );

/** The children of a horizontal stack as the cells of one row; undefined with less than two. */
function sideBySide(row: Row, cell: Cell, node: OkBlockNode, ctx: Context): Row | undefined {
  const children = node.children.filter(isDrawn);
  const found = children.flatMap((child) => cellOf(child, ctx) ?? []);
  if (found.length < 2) return undefined;
  const gap = stackGap(node);
  const width = Math.floor((cell.width - gap * (children.length - 1)) / children.length);
  const cells = found.map((child, i) => ({
    ...child,
    // Page breaks in a horizontal stack do nothing, however many levels are opened.
    noBreaks: true,
    switches: i === 0 ? [...child.switches, ...cell.switches] : child.switches,
    x: cell.x + i * (width + gap),
    width,
  }));
  const footers: Row["footers"] = [];
  addFooters([{ ...row, footers }], [node], cell.width, cell.x);
  return { ...row, cells, footers };
}

/** The rows of the container in a cell that is alone on its row; undefined when it is no container. */
function inside(row: Row, ctx: Context): Row[] | undefined {
  const cell = row.cells[0]!;
  const { node } = cell;
  if (node.status !== "ok") return undefined;
  let rows: Row[];
  const beside = isHorizontal(node) ? sideBySide(row, cell, node, ctx) : undefined;
  if (beside) rows = [{ ...beside, footers: [...beside.footers] }];
  else {
    const into = new Rows();
    into.gap = row.gap;
    into.headings = [...row.headings];
    // Page breaks in a switch candidate do nothing, opened or not.
    into.noBreaks = cell.atomic || cell.noBreaks === true;
    if (!flatten({ ...cell, atomic: false, footers: [] }, into, ctx)) return undefined;
    if (into.rows.length === 0) return undefined;
    rows = into.rows;
    rows[0]!.breakBefore = row.breakBefore;
  }
  // The switch's source and footnote go under the last row, inside those of the wrappers around.
  const last = rows.at(-1)!;
  addFooters(rows, cell.footers, cell.width, cell.x);
  for (const footer of row.footers) last.footers.push(footer);
  // Its control is drawn on the first slide only.
  if (cell.switches.length > 0)
    for (const opened of rows)
      for (const inner of opened.cells)
        if (inner.switches.some((s) => cell.switches.includes(s))) inner.once = cell.switches;
  return rows;
}

export function openRow(row: Row, ctx: Context): Row[] | undefined {
  const rows = row.cells.length > 1 ? apart(row, ctx) : inside(row, ctx);
  // Their widths are the planner's from here on, not the document's.
  for (const opened of rows ?? []) for (const cell of opened.cells) cell.opened = true;
  return rows;
}
