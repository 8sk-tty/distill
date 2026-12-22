// Blocks → rows of the 12-column grid (the unit that is never divided), and their heights.
import type { BlockNode, OkBlockNode } from "@8sk-tty/distill-schema";
import { HEADER_HEIGHT_PX } from "../../blocks/table/constants.ts";
import { ROW_HEIGHT_PX } from "../../internal/constants.ts";
import {
  BLOCK_TITLE_PX,
  CARD_CHROME_PX,
  COLUMNS,
  CONTENT_WIDTH_PX,
  GAP_PX,
  HEADING_PX,
  TABLE_OMITTED_PX,
} from "./constants.ts";
import { presentText } from "../../blocks/present-text.ts";
import { blockHeight, descriptionHeight, notesHeight, stackGap } from "./heights.ts";
import { isDrawn, isHorizontal, resolveNode, sequence, spanOf, type Entry } from "./tree.ts";
import type { PlanInput, TableFacts, TableSlice } from "./types.ts";

export type Context = Pick<PlanInput, "selection" | "tables" | "measure">;

export interface Cell {
  /** The block drawn (a switch is already its selected candidate). */
  node: BlockNode;
  x: number;
  width: number;
  /** Never divided into rows. */
  atomic: boolean;
}

export interface Row {
  cells: Cell[];
  headings: OkBlockNode[];
  /** Opened containers whose source / footnote are drawn below this row, innermost first. */
  footers: OkBlockNode[];
  /** Space above, unless the row is the first of its slide. */
  gap: number;
  breakBefore: boolean;
}

export class Rows {
  readonly rows: Row[] = [];
  pendingBreak = false;
  headings: OkBlockNode[] = [];
  /** The gap of the rows pushed next. */
  gap = GAP_PX;

  push(cells: Cell[]): void {
    // Before the first row there is nothing to break from.
    const breakBefore = this.pendingBreak && this.rows.length > 0;
    const { headings, gap } = this;
    this.rows.push({ cells, headings, footers: [], gap, breakBefore });
    this.pendingBreak = false;
    this.headings = [];
  }
}

const spanWidth = (span: number, width: number): number => {
  const unit = (width - GAP_PX * (COLUMNS - 1)) / COLUMNS;
  return Math.round(unit * span + GAP_PX * (span - 1));
};

/** Places entries as CSS grid auto placement does: a block that does not fit starts a new row. */
export function place(
  entries: readonly Entry[],
  into: Rows,
  ctx: Context,
  x = 0,
  width = CONTENT_WIDTH_PX,
): void {
  let cells: Cell[] = [];
  let column = 0;
  const close = () => {
    if (cells.length === 1 && flatten(cells[0]!, into, ctx)) {
      // Its rows are in `into`.
    } else if (cells.length > 0) into.push(cells);
    cells = [];
    column = 0;
  };
  for (const entry of entries) {
    if (entry === "break") {
      close();
      into.pendingBreak = true;
      continue;
    }
    const cell = cellOf(entry.node, ctx);
    if (!cell) continue;
    const span = entry.full ? COLUMNS : spanOf(entry.node);
    if (column + span > COLUMNS) close();
    cells.push({
      ...cell,
      x: x + (column === 0 ? 0 : spanWidth(column, width) + GAP_PX),
      width: spanWidth(span, width),
    });
    column += span;
  }
  close();
}

/** A container alone on its row gives its own rows, so breaks and tables work inside it. */
function flatten(cell: Cell, into: Rows, ctx: Context): boolean {
  const { node, atomic } = cell;
  if (atomic || node.status !== "ok") return false;
  const { type } = node.block;
  if (type !== "grid" && type !== "stack" && type !== "section") return false;
  let entries = sequence(node.children);
  if (isHorizontal(node)) {
    // A row of its own; only a single child leaves nothing side by side (page breaks do nothing).
    entries = entries.filter((e) => e !== "break");
    if (entries.length !== 1) return false;
    entries = oneColumn(entries);
  } else if (type === "stack") entries = oneColumn(entries);
  if (type === "section" && presentText(node.block.title) !== undefined)
    into.headings = [...into.headings, node];
  // The first row keeps the gap around the container; a vertical stack sets the gap between its own.
  const outer = into.gap;
  const before = into.rows.length;
  into.gap = type === "stack" && !isHorizontal(node) ? stackGap(node) : GAP_PX;
  place(entries, into, ctx, cell.x, cell.width);
  into.gap = outer;
  const first = into.rows[before];
  if (first) {
    first.gap = outer;
    if (notesHeight(node.block, cell.width) > 0) into.rows.at(-1)!.footers.push(node);
  }
  return true;
}

/** A vertical stack is one column: the spans of its children do not apply. */
export const oneColumn = (entries: readonly Entry[]): Entry[] =>
  entries.map((e) => (e === "break" ? e : { ...e, full: true }));

/** A switch is one block (m4.md §3.1): a container it selects is not divided into rows. */
function cellOf(raw: BlockNode, ctx: Context) {
  const node = resolveNode(raw, ctx.selection ?? {});
  return node && { node, atomic: node !== raw };
}

export const headingsHeight = (
  headings: readonly OkBlockNode[],
  width: number,
  ctx: Context,
): number => headings.reduce((sum, h) => sum + (ctx.measure?.heading?.(h, width) ?? HEADING_PX), 0);

export const footersHeight = (footers: readonly OkBlockNode[], width: number): number =>
  footers.reduce((sum, f) => sum + notesHeight(f.block, width), 0);

export const factsOf = (node: BlockNode, ctx: Context): TableFacts | undefined =>
  node.status === "ok" && node.block.type === "table" ? ctx.tables?.(node.block.id) : undefined;

/** `chrome` is drawn with every part of a split table, notes included. */
export function tableParts(node: OkBlockNode, facts: TableFacts, width: number) {
  const hasTotal = (node.block as { props?: { totalRow?: unknown } }).props?.totalRow !== undefined;
  const showTotal = hasTotal && !facts.filtered;
  return {
    showTotal,
    totalHidden: hasTotal && facts.filtered,
    chrome:
      CARD_CHROME_PX +
      (presentText(node.block.title) === undefined ? 0 : BLOCK_TITLE_PX) +
      descriptionHeight(node.block, width - CARD_CHROME_PX) +
      notesHeight(node.block, width) +
      HEADER_HEIGHT_PX,
    footer: (facts.omitted > 0 ? TABLE_OMITTED_PX : 0) + (showTotal ? ROW_HEIGHT_PX : 0),
  };
}

/** The `table` field of a table drawn whole; nothing for other blocks or without facts. */
export function wholeTable(node: BlockNode, width: number, ctx: Context): { table?: TableSlice } {
  const facts = factsOf(node, ctx);
  if (node.status !== "ok" || !facts) return {};
  const { showTotal, totalHidden } = tableParts(node, facts, width);
  const { rows: end, omitted } = facts;
  return { table: { start: 0, end, last: true, showTotal, totalHidden, omitted } };
}

/** Charts and tables are never measured (m4.md §3.1), nor is a container that holds one. */
function unmeasured(raw: BlockNode, ctx: Context): boolean {
  const node = resolveNode(raw, ctx.selection ?? {});
  if (!node || node.status !== "ok") return false;
  const { type } = node.block;
  if (type === "chart" || type === "table") return true;
  return node.children.some((child) => isDrawn(child) && unmeasured(child, ctx));
}

/** The height of one block at a width, containers included. */
export function cellHeight(node: BlockNode, width: number, ctx: Context): number {
  const facts = factsOf(node, ctx);
  if (node.status === "ok" && facts) {
    const { chrome, footer } = tableParts(node, facts, width);
    // An empty table keeps one line (the "no data" message).
    return chrome + Math.max(facts.rows, 1) * ROW_HEIGHT_PX + footer;
  }
  const measured = unmeasured(node, ctx) ? undefined : ctx.measure?.block?.(node, width);
  if (measured !== undefined) return measured;
  if (node.status !== "ok") return blockHeight(node, width);
  const { type } = node.block;
  if (type !== "grid" && type !== "stack" && type !== "section") return blockHeight(node, width);

  const heading =
    type === "section" && presentText(node.block.title) !== undefined
      ? headingsHeight([node], width, ctx)
      : 0;
  const notes = notesHeight(node.block, width);
  if (isHorizontal(node)) {
    const children = node.children.filter(isDrawn);
    const gap = stackGap(node);
    const each = (width - gap * (children.length - 1)) / children.length;
    const tallest = Math.max(
      0,
      ...children.map((child) => {
        const content = resolveNode(child, ctx.selection ?? {});
        return content ? cellHeight(content, Math.floor(each), ctx) : 0;
      }),
    );
    return tallest + notes;
  }
  const inner = new Rows();
  if (type === "stack") inner.gap = stackGap(node);
  const entries = sequence(node.children);
  place(type === "stack" ? oneColumn(entries) : entries, inner, ctx, 0, width);
  return inner.rows.reduce(
    (sum, row, i) => sum + (i > 0 ? row.gap : 0) + rowHeight(row, ctx).total,
    heading + notes,
  );
}

export function rowHeight(row: Row, ctx: Context) {
  const width = Math.max(...row.cells.map((c) => c.width));
  const heading = headingsHeight(row.headings, width, ctx);
  const footer = footersHeight(row.footers, width);
  const heights = row.cells.map((c) => cellHeight(c.node, c.width, ctx));
  return { heading, heights, footer, total: heading + Math.max(...heights) + footer };
}

/** Whether a row is a single table that can be divided by rows. */
export const splittable = (row: Row, ctx: Context): boolean =>
  row.cells.length === 1 && factsOf(row.cells[0]!.node, ctx) !== undefined;
