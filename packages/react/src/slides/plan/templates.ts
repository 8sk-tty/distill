// The four section templates (m4.md §3.3). Each returns false when its condition is not met; `hero`
// and `two-column` also when they would cut something (m10-rc2.md §4.2).
import type { OkBlockNode, ParsedDocument } from "@8sk-tty/distill-schema";
import { presentText } from "../../blocks/present-text.ts";
import {
  CONTENT_HEIGHT_PX,
  CONTENT_WIDTH_PX,
  COVER_FONT_PX,
  COVER_LINE_PX,
  COVER_TITLE_FONT_PX,
  COVER_TITLE_PX,
  GAP_PX,
} from "./constants.ts";
import { Pager } from "./paginate.ts";
import {
  addFooters,
  cellOf,
  fitReplicaTables,
  footersHeight,
  itemsOf,
  place,
  rowHeight,
  Rows,
  splittable,
  type Context,
  type Row,
  repeatLayout,
} from "./rows.ts";
import { textHeight } from "./text.ts";
import { resolveNode, type Entry } from "./tree.ts";
import type { SlideTemplate } from "./types.ts";

type Block = Exclude<Entry, "break">;

const HALF_WIDTH_PX = (CONTENT_WIDTH_PX - GAP_PX) / 2;

const isBlock = (entry: Entry): entry is Block => entry !== "break";

/** `tail`: the top-level section and wrappers whose notes end up below the last row. */
type Tail = readonly OkBlockNode[];

const rowsOf = (
  entries: readonly Entry[],
  ctx: Context,
  x = 0,
  width = CONTENT_WIDTH_PX,
  tail: Tail = [],
) => {
  const rows = new Rows();
  place(entries, rows, ctx, x, width);
  addFooters(rows.rows, tail, CONTENT_WIDTH_PX);
  return rows.rows;
};

function paged(rows: readonly Row[], pager: Pager): Pager {
  for (const row of rows) pager.add(row);
  return pager;
}

/** Entries on continuation slides, with the default layout. */
function rest(entries: readonly Entry[], pager: Pager, ctx: Context, tail: Tail): Pager {
  const rows = rowsOf(entries, ctx, 0, CONTENT_WIDTH_PX, tail);
  if (rows.length === 0) return pager;
  rows[0]!.breakBefore = true;
  return paged(rows, pager);
}

/** Pages a section as usual; this is also the fallback when a template's condition is not met. */
export const paginate = (
  entries: readonly Entry[],
  ctx: Context,
  tail: Tail = [],
  head = 0,
  budget?: number,
): Pager =>
  paged(rowsOf(entries, ctx, 0, CONTENT_WIDTH_PX, tail), new Pager(ctx, undefined, head, budget));

function cover(
  entries: readonly Entry[],
  section: OkBlockNode,
  ctx: Context,
  meta: ParsedDocument["meta"],
  tail: Tail,
  head: number,
  budget: number | undefined,
): Pager {
  const title = presentText(section.block.title) ?? meta.title;
  const texts = [meta.subtitle, meta.author, meta.confidentiality].flatMap(
    (text) => presentText(text) ?? [],
  );
  const rows = rowsOf(entries, ctx, 0, CONTENT_WIDTH_PX, tail);
  // Without a child there is no item to hang the notes on: they are part of the header.
  const notes =
    rows.length > 0
      ? 0
      : footersHeight(tail.map((node) => ({ node, x: 0, width: CONTENT_WIDTH_PX })));
  const headerHeight =
    notes +
    textHeight([title], CONTENT_WIDTH_PX, COVER_TITLE_FONT_PX, COVER_TITLE_PX) +
    textHeight(texts, CONTENT_WIDTH_PX, COVER_FONT_PX, COVER_LINE_PX) +
    (meta.period ? COVER_LINE_PX : 0);
  return paged(rows, new Pager(ctx, { headerHeight }, head, budget));
}

/** The first child takes the whole area; a table or repeat there is split as usual. */
function hero(
  entries: readonly Entry[],
  ctx: Context,
  tail: Tail,
  head: number,
  budget: number | undefined,
): Pager | false {
  const index = entries.findIndex(isBlock);
  if (index < 0) return false;
  const found = cellOf((entries[index] as Block).node, ctx);
  if (!found) return false;
  const others = entries.slice(index + 1);
  const pager = new Pager(ctx, undefined, head, budget);
  const area = CONTENT_HEIGHT_PX - head;
  const cell = { ...found, x: 0, width: CONTENT_WIDTH_PX, atomic: true };
  const row: Row = { cells: [cell], headings: [], footers: [], gap: GAP_PX, breakBefore: false };
  if (!others.some(isBlock)) addFooters([row], tail, CONTENT_WIDTH_PX);
  if (splittable(row, ctx)) pager.add(row);
  else {
    const fitted = fitReplicaTables(row, area, ctx);
    const { total } = rowHeight(row, fitted.ctx);
    const item = itemsOf(row, fitted.ctx)[0]!;
    item.height = Math.max(item.height, area - item.footerHeight);
    if (total > area) return false;
    if (fitted.cut.size > 0) item.overflow = true;
    pager.put([item], item.height + item.footerHeight, GAP_PX);
  }
  return rest(others, pager, ctx, tail);
}

/** First child in the left half, the others stacked in the right half. */
function twoColumn(
  entries: readonly Entry[],
  ctx: Context,
  tail: Tail,
  head: number,
  budget: number | undefined,
): Pager | false {
  const index = entries.findIndex(isBlock);
  const others = entries.slice(index + 1);
  // A break right after the first child leaves nothing to put beside it.
  if (index < 0 || !others[0] || !isBlock(others[0])) return false;
  const left = cellOf((entries[index] as Block).node, ctx);
  if (!left) return false;
  const pager = new Pager(ctx, undefined, head, budget);
  const area = CONTENT_HEIGHT_PX - head;

  // The right column first: what fits next to the left one.
  const fill = (limit: number) => {
    let used = 0;
    let next = 0;
    const right: { row: Row; y: number }[] = [];
    for (; next < others.length; next++) {
      const entry = others[next]!;
      if (entry === "break") {
        if (used > 0) break;
        continue;
      }
      const rows = rowsOf([{ ...entry, full: true }], ctx, HALF_WIDTH_PX + GAP_PX, HALF_WIDTH_PX);
      let end = used;
      const placed = rows.map((row) => {
        const y = end + (end > 0 ? row.gap : 0);
        end = y + rowHeight(row, ctx).total;
        return { row, y };
      });
      if (end > limit || rows.some((r, i) => i > 0 && r.breakBefore)) break;
      for (const place of placed) right.push(place);
      used = end;
    }
    return { right, used, next };
  };
  const notes = footersHeight(tail.map((node) => ({ node, x: 0, width: CONTENT_WIDTH_PX })));
  const done = ({ next }: { next: number }) => !others.slice(next).some(isBlock);
  let column = fill(area);
  // The section's notes go under both columns: make room for them, or push blocks to the rest.
  if (done(column) && column.used + notes > area) column = fill(area - notes);
  const { right, next } = column;
  const last = done(column);
  const used = column.used + (last ? notes : 0);

  const leftRow: Row = {
    cells: [{ ...left, x: 0, width: HALF_WIDTH_PX, atomic: true }],
    headings: [],
    footers: [],
    gap: GAP_PX,
    breakBefore: false,
  };
  if (last) addFooters([leftRow], tail, CONTENT_WIDTH_PX);
  const divided = splittable(leftRow, ctx);
  // The pager would open a left block that is too high: the template is for a block that stays whole.
  if (!divided) {
    const probe = { ...ctx, replicaHeights: undefined, replicaRows: undefined };
    const fitted = fitReplicaTables(leftRow, area, probe);
    if (rowHeight(leftRow, fitted.ctx).total > area) return false;
  }
  // The parts after the first use the full width. A repeat lays its replica rows out again for it (the
  // rows recorded at half width stay for the replicas of the first slide); a table's rows do not
  // change with the width.
  const repeat = left.node.status === "ok" && left.node.block.type === "repeat";
  pager.add(
    leftRow,
    repeat
      ? {
          width: CONTENT_WIDTH_PX,
          layout: () =>
            repeatLayout(left.node, CONTENT_WIDTH_PX, { ...ctx, replicaHeights: undefined })!,
        }
      : undefined,
  );
  if (divided && !repeat)
    for (const draft of pager.drafts.slice(1))
      for (const item of draft.items) item.width = CONTENT_WIDTH_PX;
  // A split table or repeat takes its section's notes to its last part.
  if (last && pager.drafts.length === 1)
    addFooters(
      right.map((r) => r.row),
      tail,
      CONTENT_WIDTH_PX,
    );
  for (const { row, y } of right)
    for (const item of itemsOf(row, ctx, y)) pager.drafts[0]!.items.push(item);
  const first = pager.drafts[0]!;
  first.used = Math.max(first.used, used);
  first.rows = 2;
  return rest(others.slice(next), pager, ctx, tail);
}

/** The first `kpi_grid` on top across the width, the rest below. */
function kpiChart(
  entries: readonly Entry[],
  ctx: Context,
  tail: Tail,
  head: number,
  budget: number | undefined,
): Pager | false {
  const grid = entries.filter(isBlock).find((entry) => {
    const node = resolveNode(entry.node, ctx.selection ?? {});
    return node?.status === "ok" && node.block.type === "kpi_grid";
  });
  if (!grid) return false;
  // Breaks before the first block do nothing: dropped before the grid moves in front of them.
  const others = entries.slice(entries.findIndex(isBlock)).filter((entry) => entry !== grid);
  return paginate([{ ...grid, full: true }, ...others], ctx, tail, head, budget);
}

/**
 * Runs a template that is left out when it cuts something. It lays out in maps of its own, which are
 * kept only with it: the default layout must not find the replica rows of a layout that was not used.
 */
function uncut(ctx: Context, run: (own: Context) => Pager | false): Pager | false {
  const replicaHeights = new Map<string, number>();
  const replicaRows = new Map<string, number>();
  const pager = run({ ...ctx, replicaHeights, replicaRows });
  if (!pager || pager.drafts.some((d) => d.items.some((i) => i.clipped))) return false;
  for (const [path, height] of replicaHeights) ctx.replicaHeights?.set(path, height);
  for (const [path, rows] of replicaRows) ctx.replicaRows?.set(path, rows);
  return pager;
}

export function applyTemplate(
  template: SlideTemplate,
  section: OkBlockNode,
  entries: readonly Entry[],
  ctx: Context,
  meta: ParsedDocument["meta"],
  tail: Tail,
  head: number,
  /** The same for every attempt on a section, `paginate` included. */
  budget?: number,
): Pager | false {
  switch (template) {
    case "cover":
      return cover(entries, section, ctx, meta, tail, head, budget);
    case "hero":
      return uncut(ctx, (own) => hero(entries, own, tail, head, budget));
    case "two-column":
      return uncut(ctx, (own) => twoColumn(entries, own, tail, head, budget));
    case "kpi-chart":
      return kpiChart(entries, ctx, tail, head, budget);
    default:
      return false;
  }
}
