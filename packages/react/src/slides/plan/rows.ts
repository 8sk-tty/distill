// Blocks → rows of the 12-column grid (the unit that is never divided), and their heights.
import { highest, lowest } from "./extrema.ts";
import type { ParsedDocument } from "@8sk-tty/distill-schema";
import { drawnBlock, withoutReplica } from "../../renderer/replica.tsx";
import type { BlockNode, OkBlockNode } from "@8sk-tty/distill-schema";
import { HEADER_HEIGHT_PX } from "../../blocks/table/constants.ts";
import { ROW_HEIGHT_PX } from "../../internal/constants.ts";
import {
  CARD_CHROME_PX,
  COLUMNS,
  CONTENT_WIDTH_PX,
  GAP_PX,
  HEADING_FONT_PX,
  HEADING_LINE_PX,
  HEADING_PX,
  REPEAT_TITLE_GAP_PX,
  SMALL_FONT_PX,
  SMALL_LINE_PX,
  TABLE_MESSAGE_PADDING_PX,
  TABLE_OMITTED_PX,
  TABLE_TOOLBAR_PX,
  TITLE_FONT_PX,
  TITLE_LINE_PX,
  SWITCH_CONTROL_PX,
} from "./constants.ts";
import { presentText } from "../../blocks/present-text.ts";
import { blockHeight, descriptionHeight, notesHeight, stackGap, titleHeight } from "./heights.ts";
import { slideReplicas, type RepeatNodeBlock, type SlideReplica } from "./replicas.ts";
import { textHeight } from "./text.ts";
import {
  isDrawn,
  isHorizontal,
  resolveNode,
  sequence,
  spanOf,
  unwrap,
  type BlockEntry,
  type Entry,
} from "./tree.ts";
import type { PlanInput, PlannedItem, TableFacts, TableSlice } from "./types.ts";

export type Context = Pick<
  PlanInput,
  "selection" | "tables" | "rows" | "measure" | "bare" | "formatCell" | "notices"
> & {
  /** The document's datasets: how many replicas a `repeat` draws comes from them. */
  datasets?: ParsedDocument["datasets"] | undefined;
  /** Every id written in the document, which replica ids stay clear of. */
  ids?: ReadonlySet<string> | undefined;
  /** Filled with the row height of each replica laid out, for `SlidePlan.replicaHeights`. */
  replicaHeights?: Map<string, number> | undefined;
  /** Filled with the entries drawn by each replica table that does not fit, for `SlidePlan.replicaRows`. */
  replicaRows?: Map<string, number> | undefined;
  /** By replica path: the most entries its tables may draw, for rows that must be cut. */
  replicaCaps?: ReadonlyMap<string, number> | undefined;
  /** Replica paths left out of the height of their row of replicas, while the caps are being found. */
  ignored?: Pick<ReadonlySet<string>, "has"> | undefined;
  /** Also while the caps are being found: the height of blocks side by side, when not the tallest's. */
  beside?: ((sides: readonly Side[]) => number) | undefined;
  /**
   * Also while the caps are being found: a block other than a repeat that is higher than this by itself
   * counts as no height, so that a neighbour that is too tall does not stop a repeat from being cut.
   */
  limit?: number | undefined;
};

/** One of the blocks drawn side by side, and what it takes of their common height. */
export interface Side {
  node: BlockNode;
  height: number;
}

const besideHeight = (sides: readonly Side[], ctx: Context): number =>
  ctx.beside
    ? ctx.beside(sides)
    : highest(
        sides.map((s) => s.height),
        0,
      );

export interface Cell {
  /** The block drawn (a switch is already its selected candidate). */
  node: BlockNode;
  x: number;
  width: number;
  /** Never divided into rows. */
  atomic: boolean;
  /** Switches with a source / footnote, drawn under this cell, innermost first. */
  footers: OkBlockNode[];
  /** Every switch the cell was reached through, innermost first: each has a control on top. */
  switches: OkBlockNode[];
  /** Of `switches`, those of an opened container: their control is on its first part only. */
  once?: readonly OkBlockNode[];
  /** Page breaks still do nothing when this cell is opened. */
  noBreaks?: boolean;
  /** A cell of a row the planner opened. */
  opened?: boolean;
}

/** A heading or a container's notes, with the place of that container. */
export interface Framed {
  node: OkBlockNode;
  x: number;
  width: number;
}

export interface Row {
  cells: Cell[];
  headings: Framed[];
  /** Containers whose source / footnote are drawn below this row, innermost first. */
  footers: Framed[];
  /** Space above, unless the row is the first of its slide. */
  gap: number;
  breakBefore: boolean;
}

const hasNotes = (node: OkBlockNode) => notesHeight(node.block, CONTENT_WIDTH_PX) > 0;

/** Adds containers that end at the last row and have notes. */
export function addFooters(
  rows: readonly Row[],
  nodes: readonly OkBlockNode[],
  width: number,
  x = 0,
) {
  const last = rows.at(-1);
  if (last === undefined) return;
  for (const node of nodes) if (hasNotes(node)) last.footers.push({ node, x, width });
}

export class Rows {
  readonly rows: Row[] = [];
  pendingBreak = false;
  headings: Framed[] = [];
  /** The gap of the rows pushed next. */
  gap = GAP_PX;
  /** Page breaks do nothing (under a horizontal stack, or in a switch candidate). */
  noBreaks = false;

  push(cells: Cell[]): void {
    // Before the first row there is nothing to break from.
    const breakBefore = this.pendingBreak && this.rows.length > 0;
    const { headings, gap } = this;
    const kept = this.noBreaks ? cells.map((cell) => ({ ...cell, noBreaks: true })) : cells;
    this.rows.push({ cells: kept, headings, footers: [], gap, breakBefore });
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
  let members: BlockEntry[] = [];
  let column = 0;
  const close = () => {
    if (cells.length === 0) return;
    const [gap, noBreaks] = [into.gap, into.noBreaks];
    into.gap = members[0]!.gap ?? gap;
    into.noBreaks = noBreaks || members.some((m) => m.noBreaks === true);
    if (cells.length !== 1 || !flatten(cells[0]!, into, ctx)) into.push(cells);
    into.gap = gap;
    into.noBreaks = noBreaks;
    addFooters(
      into.rows,
      members.flatMap((m) => m.footers ?? []),
      width,
      x,
    );
    cells = [];
    members = [];
    column = 0;
  };
  for (const entry of entries) {
    if (entry === "break") {
      if (into.noBreaks) continue;
      close();
      into.pendingBreak = true;
      continue;
    }
    const cell = cellOf(entry.node, ctx);
    if (!cell) continue;
    if (entry.switches) cell.switches = [...cell.switches, ...entry.switches];
    const span = entry.full ? COLUMNS : spanOf(entry.node);
    if (column + span > COLUMNS) close();
    cells.push({
      ...cell,
      x: x + (column === 0 ? 0 : spanWidth(column, width) + GAP_PX),
      width: spanWidth(span, width),
    });
    members.push(entry);
    column += span;
    // The wrapper's notes end its row: later blocks must not join it above them.
    if (entry.footers?.some(hasNotes)) close();
  }
  close();
}

/** A container alone on its row gives its own rows, so breaks and tables work inside it. */
export function flatten(cell: Cell, into: Rows, ctx: Context): boolean {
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
    into.noBreaks = true;
  } else if (type === "stack") entries = oneColumn(entries);
  // Controls handed down by an opened switch candidate go on to the first block of this one.
  if (cell.switches.length > 0) {
    const first = entries.findIndex((e) => e !== "break");
    entries = entries.map((e, i) =>
      i !== first || e === "break"
        ? e
        : { ...e, switches: [...(e.switches ?? []), ...cell.switches] },
    );
  }
  if (type === "section" && presentText(node.block.title) !== undefined)
    into.headings = [...into.headings, { node, x: cell.x, width: cell.width }];
  // The first row keeps the gap around the container; a vertical stack sets the gap between its own.
  const outer = into.gap;
  const before = into.rows.length;
  into.gap = type === "stack" && !isHorizontal(node) ? stackGap(node) : GAP_PX;
  place(entries, into, ctx, cell.x, cell.width);
  into.gap = outer;
  const first = into.rows[before];
  if (first) {
    first.gap = outer;
    addFooters(into.rows, [node], cell.width, cell.x);
  }
  return true;
}

/** A vertical stack is one column: the spans of its children do not apply. */
export const oneColumn = (entries: readonly Entry[]): Entry[] =>
  entries.map((e) => (e === "break" ? e : { ...e, full: true }));

/** A switch is one block (m4.md §3.1): a container it selects is not divided into rows. */
export function cellOf(raw: BlockNode, ctx: Context) {
  const found = unwrap(raw, ctx.selection ?? {});
  return (
    found && {
      node: found.node,
      atomic: found.node !== raw,
      footers: found.switches.filter(hasNotes),
      switches: found.switches,
    }
  );
}

/** What the controls of a cell's switches take above its block. */
export const controlsHeight = (switches: readonly OkBlockNode[]): number =>
  switches.length * SWITCH_CONTROL_PX;

export const headingsHeight = (headings: readonly Framed[], ctx: Context): number =>
  headings.reduce((sum, { node, width }) => {
    const measured = ctx.measure?.heading?.(node, width);
    if (measured !== undefined) return sum + measured;
    const title = presentText(node.block.title) ?? "";
    const lines = textHeight([title], width, HEADING_FONT_PX, HEADING_LINE_PX);
    return sum + HEADING_PX + lines - HEADING_LINE_PX;
  }, 0);

export const footersHeight = (footers: readonly Framed[]): number =>
  footers.reduce((sum, f) => sum + notesHeight(f.node.block, f.width), 0);

/** The notes of the switches a cell was reached through, at its width. */
export const cellNotes = (footers: readonly OkBlockNode[], width: number): number =>
  footersHeight(footers.map((node) => ({ node, x: 0, width })));

export const factsOf = (node: BlockNode, ctx: Context): TableFacts | undefined =>
  node.status === "ok" && node.block.type === "table" ? ctx.tables?.(node.block.id) : undefined;

const headerExtra = (node: OkBlockNode, width: number, ctx: Context): number =>
  ctx.measure?.header?.(node, width) ?? 0;

/** `chrome` is drawn with every part of a split table, notes included. */
export function tableParts(node: OkBlockNode, facts: TableFacts, width: number, ctx: Context) {
  const hasTotal = (node.block as { props?: { totalRow?: unknown } }).props?.totalRow !== undefined;
  const showTotal = hasTotal && !facts.filtered;
  return {
    showTotal,
    totalHidden: hasTotal && facts.filtered,
    chrome:
      CARD_CHROME_PX +
      titleHeight(node.block, width - CARD_CHROME_PX) +
      descriptionHeight(node.block, width - CARD_CHROME_PX) +
      headerExtra(node, width, ctx) +
      notesHeight(node.block, width, ctx.notices?.(node.block)) +
      (facts.toolbar ? TABLE_TOOLBAR_PX : 0) +
      HEADER_HEIGHT_PX,
    footer: (facts.omitted > 0 ? TABLE_OMITTED_PX : 0) + (showTotal ? ROW_HEIGHT_PX : 0),
  };
}

/**
 * The height of `rows` rows of a table. Without rows it is that of the text drawn in their place,
 * wrapped in the card, and never less than one row.
 */
export function tableBodyHeight(facts: TableFacts, rows: number, width: number): number {
  if (rows > 0) return rows * ROW_HEIGHT_PX;
  if (facts.emptyText === undefined) return ROW_HEIGHT_PX;
  const inner = width - CARD_CHROME_PX;
  const text = textHeight([facts.emptyText], inner, SMALL_FONT_PX, SMALL_LINE_PX);
  return Math.max(ROW_HEIGHT_PX, TABLE_MESSAGE_PADDING_PX + text);
}

/** The `table` field of a table drawn whole; nothing for other blocks or without facts. */
export function wholeTable(node: BlockNode, width: number, ctx: Context): { table?: TableSlice } {
  const facts = factsOf(node, ctx);
  if (node.status !== "ok" || !facts) return {};
  const { showTotal, totalHidden } = tableParts(node, facts, width, ctx);
  const { rows: end, omitted } = facts;
  return { table: { start: 0, end, last: true, showTotal, totalHidden, omitted } };
}

/** Charts and tables are never measured (m4.md §3.1), nor is a container that holds one. */
function unmeasured(raw: BlockNode, ctx: Context): boolean {
  const node = resolveNode(raw, ctx.selection ?? {});
  if (!node || node.status !== "ok") return false;
  const { type } = drawnBlock(node.block);
  if (type === "chart" || type === "table") return true;
  return node.children.some((child) => isDrawn(child) && unmeasured(child, ctx));
}

/**
 * `repeat.props.columns` when it is not written. On slides the plan and the view use the same number,
 * `columns ?? 3`, on screen and in print: no tier or print cap.
 */
export const REPEAT_COLUMNS = 3;

/** The ids of a document that wrote none: one set, so that an expansion can be told to be the same. */
const NO_IDS: ReadonlySet<string> = new Set();

export interface RepeatLayout {
  replicas: SlideReplica[];
  columns: number;
  /** The height of each row of replicas. */
  rows: number[];
  /**
   * The repeat's title and description and the gap under them, drawn on every part; with no replicas,
   * the empty display too.
   */
  head: number;
  /** The omitted line under the last row, and the gap above it. */
  omitted: number;
  /** The repeat's own source and footnote, drawn on every part. */
  notes: number;
}

/**
 * The rows of replicas a `repeat` is divided at (m6.md 3.2): `columns` replicas side by side, each
 * row as tall as its tallest. A replica chart takes the planned chart height and a table its facts
 * (both plus what a `blockHeader` slot adds); any other replica is measured at its own width.
 * Undefined while the replicas are not known, and for a repeat drawn as one fallback card.
 */
export function repeatLayout(
  node: BlockNode,
  width: number,
  ctx: Context,
): RepeatLayout | undefined {
  if (node.status !== "ok" || node.block.type !== "repeat" || ctx.bare?.(node)) return undefined;
  const ids = ctx.ids ?? NO_IDS;
  const expansion = slideReplicas(node, ctx.datasets, ids, ctx.rows, ctx.formatCell);
  if (!expansion) return undefined;
  const block = node.block as RepeatNodeBlock;
  const columns = block.props.columns ?? REPEAT_COLUMNS;
  const each = Math.floor((width - GAP_PX * (columns - 1)) / columns);
  const { measure } = ctx;
  const contextOf = (replica: SlideReplica): Context => ({
    // A replica has the rows of one value, so its table draws no total row (ADR 0002 D-5).
    tables: (id) => {
      const facts = ctx.tables?.(id);
      return facts && capped({ ...facts, filtered: true }, ctx.replicaCaps?.get(replica.node.path));
    },
    notices: ctx.notices,
    ...(measure
      ? {
          measure: {
            ...(measure.header
              ? {
                  header: (card, at) =>
                    measure.header!(card, at, { repeat: node, replica, by: block.props.by, ids }),
                }
              : {}),
            block: (drawn, at) =>
              measure.block?.(drawn, at, { repeat: node, replica, by: block.props.by, ids }),
          },
        }
      : {}),
  });
  const { replicas } = expansion;
  const rows: number[] = [];
  for (let start = 0; start < replicas.length; start += columns) {
    const row = replicas
      .slice(start, start + columns)
      .filter((r) => !ctx.ignored?.has(r.node.path));
    rows.push(
      highest(
        row.map((r) => cellHeight(r.node, each, contextOf(r))),
        0,
      ),
    );
  }
  const around = aroundHeights(block, width, replicas.length, ctx);
  const layout = {
    replicas,
    columns,
    rows,
    head: around.head,
    omitted: expansion.omitted > 0 ? GAP_PX + SMALL_LINE_PX : 0,
    notes: around.notes,
  };
  recordRows(layout, ctx);
  return layout;
}

/**
 * The heights of a repeat's head and notes by width. One planning pass asks for them once per probe,
 * and measuring a long text every time would add up.
 */
const aroundCache = new WeakMap<RepeatNodeBlock, Map<number, { head: number; notes: number }>>();

function aroundHeights(block: RepeatNodeBlock, width: number, replicas: number, ctx: Context) {
  // Without a replica to say what was cut, the repeat does (renderer/dataset-notices.ts). Those
  // notices depend on the context, so nothing is kept then.
  if (replicas === 0)
    return {
      head: repeatHeadHeight(block, width, 0),
      notes: notesHeight(block, width, ctx.notices?.(block, true)),
    };
  let widths = aroundCache.get(block);
  if (!widths) aroundCache.set(block, (widths = new Map()));
  let found = widths.get(width);
  if (!found) {
    found = {
      head: repeatHeadHeight(block, width, replicas),
      notes: notesHeight(block, width, []),
    };
    widths.set(width, found);
  }
  return found;
}

/** Writes the row height of the replicas from row `from` on. */
export function recordRows(layout: RepeatLayout, ctx: Context, from = 0): void {
  const { replicas, columns, rows } = layout;
  for (let i = from * columns; i < replicas.length; i++)
    ctx.replicaHeights?.set(replicas[i]!.node.path, rows[Math.floor(i / columns)]!);
}

/**
 * What a part of a `repeat` draws over its replicas (blocks/repeat): the title and description, without
 * a card and so at the full width, and the gap under them. With no replicas, the empty display ends it.
 */
function repeatHeadHeight(block: RepeatNodeBlock, width: number, replicas: number): number {
  const title = presentText(block.title);
  const description = presentText(block.description);
  const lines = [
    ...(title === undefined ? [] : [textHeight([title], width, TITLE_FONT_PX, TITLE_LINE_PX)]),
    ...(description === undefined
      ? []
      : [textHeight([description], width, SMALL_FONT_PX, SMALL_LINE_PX)]),
  ];
  const named =
    lines.length === 0
      ? 0
      : lines.reduce((sum, height) => sum + height, 0) +
        REPEAT_TITLE_GAP_PX * (lines.length - 1) +
        GAP_PX;
  return replicas === 0 ? named + SMALL_LINE_PX : named;
}

/**
 * The entries a table cut to `cap` draws. A group heading is never the last of them, so what is left
 * ends with a data row; 0 when no data row would be left.
 */
function drawnEntries(facts: TableFacts, cap: number): number {
  const headings = new Set(facts.headings);
  let end = Math.min(cap, facts.rows);
  while (end > 0 && headings.has(end - 1)) end--;
  return end;
}

/**
 * A table that draws `cap` entries at most; the rows left out take the omitted line. A table that
 * would be left without a data row stays whole.
 */
function capped(facts: TableFacts, cap: number | undefined): TableFacts {
  if (cap === undefined || facts.rows <= cap) return facts;
  const rows = drawnEntries(facts, cap);
  return rows === 0 ? facts : { ...facts, rows, omitted: Math.max(facts.omitted, 1) };
}

/** The fewest entries a table can be cut to: up to its first data row. */
function fewestEntries(facts: TableFacts): number {
  const headings = new Set(facts.headings);
  let first = 0;
  while (headings.has(first)) first++;
  return first + 1;
}

type Probe = Pick<Context, "replicaCaps" | "ignored" | "beside">;

/** Side by side, the least that any side takes: never more than any other probe counts there. */
const least = (sides: readonly Side[]): number =>
  sides.length > 0 ? lowest(sides.map((s) => s.height)) : 0;

const holdsPath = (outer: string, path: string): boolean =>
  path === outer || path.startsWith(`${outer}.`);

/**
 * Side by side, only what is on the way to `path` (or inside it) counts; where nothing is, the least
 * that any side takes. So a probe asks whether that one block can fit at all. The blocks of `without`
 * never count: they are already known not to.
 */
const towards =
  (path: string, without: ReadonlySet<BlockNode>) =>
  (sides: readonly Side[]): number => {
    const kept = sides.filter((s) => !without.has(s.node));
    const on = kept.filter((s) => holdsPath(s.node.path, path) || holdsPath(path, s.node.path));
    if (on.length > 0) return highest(on.map((s) => s.height));
    return kept.length > 0 ? lowest(kept.map((s) => s.height)) : 0;
  };

const leavingOut =
  (without: ReadonlySet<BlockNode>) =>
  (sides: readonly Side[]): number =>
    highest(
      sides.filter((s) => !without.has(s.node)).map((s) => s.height),
      0,
    );

/**
 * The most entries the tables of these replicas can draw for `fits` to hold, by replica path: first one
 * cap for all of them, then, repeat by repeat in document order, as many more as there is room for. The
 * replicas of one repeat have one cap. A table never goes under its own fewest entries, so where there
 * is no room for more, a table whose fewest are more than another's draws more.
 *
 * What cannot be made to fit even with its tables cut to their fewest entries changes nothing for the
 * others: such a replica, and such a block of `blocks` (the blocks inside the cell, inner ones first)
 * beside another. Its tables are cut to their fewest entries (m10-rc2.md §4.2). Undefined when no
 * table has a row to leave out.
 */
export function largestCaps(
  replicas: readonly SlideReplica[],
  ctx: Context,
  fits: (probe: Probe) => boolean,
  blocks: readonly BlockNode[] = [],
): ReadonlyMap<string, number> | undefined {
  /** The fewest entries each replica's table can be cut to, by path; only those with rows to leave out. */
  const fewest = new Map<string, number>();
  for (const { node } of replicas) {
    // A template is a chart, a table or a custom block: only a table has rows to leave out.
    const facts = factsOf(node, ctx);
    if (facts && fewestEntries(facts) < facts.rows) fewest.set(node.path, fewestEntries(facts));
  }
  // Nothing to cut: no probe is worth laying the cell out for.
  if (fewest.size === 0) return undefined;
  const paths = new Set(replicas.map((r) => r.node.path));
  // Each probe lays the whole cell out, so one that answers for all replicas or all blocks comes first.
  // Too high with no replica drawn at all: no replica fits, so every table is cut to its fewest.
  if (!fits({ replicaCaps: new Map(), ignored: paths, beside: least })) return fewest;
  // Everything fits with the tables at their fewest: so does each replica and each block alone.
  const allFit = fits({ replicaCaps: fewest, ignored: new Set(), beside: leavingOut(new Set()) });
  const hopeless = new Set<string>();
  const shut = new Set<BlockNode>();
  let able: { path: string; low: number; rows: number }[] = [];
  /** Tables that cannot fit: cut to their fewest entries all the same. */
  const stuck = new Map<string, number>();
  for (const { node } of replicas) {
    const facts = factsOf(node, ctx);
    const low = fewest.get(node.path) ?? 0;
    if (allFit) {
      if (facts && low > 0) able.push({ path: node.path, low, rows: facts.rows });
      continue;
    }
    const alone: Probe = {
      replicaCaps: new Map(low > 0 ? [[node.path, low]] : []),
      ignored: { has: (path: string) => path !== node.path && paths.has(path) },
      beside: towards(node.path, shut),
    };
    if (!fits(alone)) {
      hopeless.add(node.path);
      if (low > 0) stuck.set(node.path, low);
    } else if (facts && low > 0) able.push({ path: node.path, low, rows: facts.rows });
  }
  // What stands beside the tables matters only to a table that can be cut.
  if (able.length === 0) return stuck.size > 0 ? stuck : undefined;
  const floors = new Map(able.map((r) => [r.path, r.low]));
  const atFloors = (beside: Probe["beside"]) =>
    fits({ replicaCaps: floors, ignored: hopeless, beside });
  // Too high even with nothing side by side counted: no block fits, so neither do the tables in them.
  if (!allFit && !atFloors(() => 0)) return new Map([...stuck, ...floors]);
  // Each block alone, unless they all fit together.
  if (!allFit && !(hopeless.size > 0 && atFloors(leavingOut(shut))))
    for (const block of blocks) if (!atFloors(towards(block.path, shut))) shut.add(block);
  able = able.filter((r) => {
    const out = [...shut].some((block) => holdsPath(block.path, r.path));
    if (out) stuck.set(r.path, r.low);
    return !out;
  });
  const rest = () => (stuck.size > 0 ? stuck : undefined);
  if (able.length === 0) return rest();
  const holds = (caps: ReadonlyMap<string, number>) =>
    fits({ replicaCaps: caps, ignored: hopeless, beside: leavingOut(shut) });
  /** The highest cap from `low` to `high` that `ok` holds for; `low` is known to. */
  const search = (low: number, high: number, ok: (cap: number) => boolean) => {
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (ok(middle)) low = middle;
      else high = middle - 1;
    }
    return low;
  };
  // A cap under the fewest entries of a table would leave it whole, so each table keeps at least those.
  const at = (cap: number) => new Map(able.map((r) => [r.path, Math.max(r.low, cap)]));
  const lows = able.map((r) => r.low);
  const shared = highest(lows);
  const roomy = holds(at(shared));
  const lowestCap = roomy ? shared : lowest(lows);
  if (!roomy && !holds(at(lowestCap))) {
    for (const r of able) stuck.set(r.path, r.low);
    return stuck;
  }
  const most = roomy ? highest(able.map((r) => r.rows - 1)) : shared - 1;
  const common = search(lowestCap, most, (cap) => holds(at(cap)));
  const caps = at(common);
  for (const repeat of new Set(able.map((r) => withoutReplica(r.path)))) {
    const own = able.filter((r) => withoutReplica(r.path) === repeat);
    const rows = highest(own.map((r) => r.rows));
    const raised = (cap: number) =>
      new Map([...caps, ...own.map((r) => [r.path, Math.max(r.low, cap)] as const)]);
    if (rows <= common) continue;
    // Whole tables first: without the line for the left-out rows they can be lower than all but one row.
    const cap = holds(raised(rows))
      ? rows
      : search(common, rows - 1, (value) => holds(raised(value)));
    for (const r of own) caps.set(r.path, Math.max(r.low, cap));
  }
  return new Map([...stuck, ...caps]);
}

/** Records the replica tables that `caps` cuts; true when there is one. */
export function recordCaps(
  replicas: readonly SlideReplica[],
  caps: ReadonlyMap<string, number>,
  ctx: Context,
): boolean {
  let cut = false;
  for (const { node } of replicas) {
    const facts = factsOf(node, ctx);
    if (!facts) continue;
    const drawn = capped(facts, caps.get(node.path)).rows;
    if (drawn === facts.rows) continue;
    ctx.replicaRows?.set(node.path, drawn);
    cut = true;
  }
  return cut;
}

/** The repeats drawn in a cell, containers and switches included. */
function repeatsIn(raw: BlockNode, ctx: Context): OkBlockNode[] {
  const node = resolveNode(raw, ctx.selection ?? {});
  if (!node || node.status !== "ok") return [];
  if (node.block.type === "repeat") return [node];
  return node.children.filter(isDrawn).flatMap((child) => repeatsIn(child, ctx));
}

/** The blocks inside a cell, inner ones first; what a repeat draws is its replicas, not blocks. */
function blocksIn(raw: BlockNode, ctx: Context): BlockNode[] {
  const node = resolveNode(raw, ctx.selection ?? {});
  if (!node || node.status !== "ok" || node.block.type === "repeat") return [];
  return node.children.filter(isDrawn).flatMap((child) => {
    const found = resolveNode(child, ctx.selection ?? {});
    return found ? [...blocksIn(found, ctx), found] : [];
  });
}

/**
 * A row that is not divided into slides and is higher than `space`: in each of its cells that is too
 * high for it, the replica tables of the repeats draw as many rows as let that cell fit. A cell that
 * cannot be made to fit, or has no repeat, keeps its own overflow mark and changes nothing for the
 * others. Returns the context to lay the row out with, and the cells that lost rows.
 */
export function fitReplicaTables(
  row: Row,
  space: number,
  ctx: Context,
): { ctx: Context; cut: ReadonlySet<BlockNode> } {
  const cut = new Set<BlockNode>();
  if (rowHeight(row, ctx).total <= space) return { ctx, cut };
  const probe = { ...ctx, replicaHeights: undefined };
  const all = new Map<string, number>();
  for (const cell of row.cells) {
    const alone = { ...row, cells: [cell] };
    const { total, heading, footer, notes } = rowHeight(alone, probe);
    if (total <= space) continue;
    const limit = space - heading - footer - notes[0]! - controlsHeight(cell.switches);
    const replicas = repeatsIn(cell.node, ctx).flatMap(
      (repeat) => repeatLayout(repeat, cell.width, probe)?.replicas ?? [],
    );
    const caps = largestCaps(
      replicas,
      ctx,
      (at) => rowHeight(alone, { ...probe, ...at, limit }).total <= space,
      blocksIn(cell.node, ctx),
    );
    if (!caps) continue;
    for (const [path, cap] of caps) all.set(path, cap);
    if (recordCaps(replicas, caps, ctx)) cut.add(cell.node);
  }
  return { ctx: cut.size > 0 ? { ...ctx, replicaCaps: all } : ctx, cut };
}

/** The height of the part of a repeat that draws the replica rows `[start, end)`. */
export function repeatPartHeight(layout: RepeatLayout, start: number, end: number): number {
  const rows = layout.rows.slice(start, end);
  return (
    layout.head +
    rows.reduce((sum, height) => sum + height, 0) +
    GAP_PX * Math.max(rows.length - 1, 0) +
    (end === layout.rows.length ? layout.omitted : 0) +
    layout.notes
  );
}

const noticesOf = (node: BlockNode, ctx: Context): readonly string[] | undefined =>
  node.status === "ok" ? ctx.notices?.(node.block) : undefined;

/** The height of one block at a width, containers included. */
export function cellHeight(node: BlockNode, width: number, ctx: Context): number {
  const height = drawnHeight(node, width, ctx);
  const over = ctx.limit !== undefined && height > ctx.limit && !holdsBlocks(node);
  return over ? 0 : height;
}

/** A container or a repeat: its height is that of what is in it. */
const holdsBlocks = (node: BlockNode): boolean =>
  node.status === "ok" && ["grid", "stack", "section", "repeat"].includes(node.block.type);

function drawnHeight(node: BlockNode, width: number, ctx: Context): number {
  const facts = factsOf(node, ctx);
  if (node.status === "ok" && facts) {
    const { chrome, footer } = tableParts(node, facts, width, ctx);
    return chrome + tableBodyHeight(facts, facts.rows, width) + footer;
  }
  if (node.status === "ok" && node.block.type === "repeat") {
    const layout = repeatLayout(node, width, ctx);
    // With no replicas it is drawn whole to be measured: a `blockEmpty` slot has any height.
    if (layout?.replicas.length === 0) {
      const drawn = ctx.measure?.block?.(node, width);
      if (drawn !== undefined) return drawn;
    }
    // Not known yet: the fallback height, until the plan is made again.
    return layout
      ? repeatPartHeight(layout, 0, layout.rows.length)
      : blockHeight(node, width, noticesOf(node, ctx));
  }
  const measured = unmeasured(node, ctx) ? undefined : ctx.measure?.block?.(node, width);
  if (measured !== undefined) return measured;
  if (node.status !== "ok") return blockHeight(node, width, noticesOf(node, ctx));
  const { type } = node.block;
  if (type === "chart" || type === "table")
    return blockHeight(node, width, noticesOf(node, ctx)) + headerExtra(node, width, ctx);
  if (type !== "grid" && type !== "stack" && type !== "section")
    return blockHeight(node, width, noticesOf(node, ctx));

  const heading =
    type === "section" && presentText(node.block.title) !== undefined
      ? headingsHeight([{ node, x: 0, width }], ctx)
      : 0;
  const notes = notesHeight(node.block, width);
  if (isHorizontal(node)) {
    const children = node.children.filter(isDrawn);
    const gap = stackGap(node);
    const each = (width - gap * (children.length - 1)) / children.length;
    const at = Math.floor(each);
    const sides = children.flatMap((child) => {
      const cell = cellOf(child, ctx);
      if (!cell) return [];
      const height =
        controlsHeight(cell.switches) +
        cellHeight(cell.node, at, ctx) +
        cellNotes(cell.footers, at);
      return [{ node: cell.node, height }];
    });
    return besideHeight(sides, ctx) + notes;
  }
  const inner = new Rows();
  // Nothing measured here is divided into slides, so page breaks do nothing.
  inner.noBreaks = true;
  if (type === "stack") inner.gap = stackGap(node);
  const entries = sequence(node.children);
  place(type === "stack" ? oneColumn(entries) : entries, inner, ctx, 0, width);
  return inner.rows.reduce(
    (sum, row, i) => sum + (i > 0 ? row.gap : 0) + rowHeight(row, ctx).total,
    heading + notes,
  );
}

export function rowHeight(row: Row, ctx: Context) {
  const heading = headingsHeight(row.headings, ctx);
  const footer = footersHeight(row.footers);
  const heights = row.cells.map(
    (c) => controlsHeight(c.switches) + cellHeight(c.node, c.width, ctx),
  );
  const notes = row.cells.map((c) => cellNotes(c.footers, c.width));
  const sides = row.cells.map((c, i) => ({ node: c.node, height: heights[i]! + notes[i]! }));
  const tallest = besideHeight(sides, ctx);
  return { heading, heights, notes, footer, total: heading + tallest + footer };
}

/** The items of a row whose top (its headings included) is at `y`. */
export function itemsOf(row: Row, ctx: Context, y = 0): PlannedItem[] {
  const { heading, heights, notes, footer } = rowHeight(row, ctx);
  return row.cells.map((cell, i) => ({
    node: cell.node,
    x: cell.x,
    y: y + heading,
    width: cell.width,
    height: heights[i]!,
    headings: row.headings.map((h) => h.node),
    headingHeight: heading,
    footers: [...cell.footers, ...row.footers.map((f) => f.node)],
    footerHeight: notes[i]! + footer,
    ...wholeTable(cell.node, cell.width, ctx),
    ...drawnAround(cell, row.headings, row.footers),
  }));
}

/**
 * The switch notes drawn under an item itself, at its width. Those of an opened switch are framed like
 * a container's: they are drawn once, however many items list them.
 */
export const ownNotes = (item: PlannedItem): OkBlockNode[] =>
  item.footers.filter((f) => f.block.type === "switch" && !item.frames?.has(f));

/** The `frames`, `switches` and `opened` of an item; each only when it has one. */
export function drawnAround(
  cell: Cell,
  headings: readonly Framed[],
  footers: readonly Framed[],
): Pick<PlannedItem, "frames" | "switches" | "opened"> {
  const framed = [...headings, ...footers];
  return {
    ...(framed.length > 0
      ? { frames: new Map(framed.map(({ node, x, width }) => [node, { x, width }])) }
      : {}),
    ...(cell.switches.length > 0 ? { switches: cell.switches } : {}),
    ...(cell.opened ? { opened: true } : {}),
  };
}

/** Whether a row is a single table or repeat that can be divided by rows. */
export const splittable = (row: Row, ctx: Context): boolean => {
  if (row.cells.length !== 1) return false;
  const { node, width } = row.cells[0]!;
  if (factsOf(node, ctx) !== undefined) return true;
  return (repeatLayout(node, width, ctx)?.rows.length ?? 0) > 1;
};
