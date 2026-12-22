// The four section templates (m4.md §3.3). Each returns false when its condition is not met.
import type { OkBlockNode, ParsedDocument } from "@8sk-tty/distill-schema";
import { presentText } from "../../blocks/present-text.ts";
import {
  CONTENT_HEIGHT_PX,
  CONTENT_WIDTH_PX,
  COVER_LINE_PX,
  COVER_TITLE_PX,
  GAP_PX,
} from "./constants.ts";
import { Pager } from "./paginate.ts";
import {
  factsOf,
  place,
  rowHeight,
  Rows,
  splittable,
  wholeTable,
  type Context,
  type Row,
} from "./rows.ts";
import { resolveNode, sequence, type Entry } from "./tree.ts";
import type { SlideTemplate } from "./types.ts";

type Block = Exclude<Entry, "break">;

const HALF_WIDTH_PX = (CONTENT_WIDTH_PX - GAP_PX) / 2;

const isBlock = (entry: Entry): entry is Block => entry !== "break";

const rowsOf = (entries: readonly Entry[], ctx: Context, x = 0, width = CONTENT_WIDTH_PX) => {
  const rows = new Rows();
  place(entries, rows, ctx, x, width);
  return rows.rows;
};

function paged(rows: readonly Row[], pager: Pager): Pager {
  for (const row of rows) pager.add(row);
  return pager;
}

/** Entries on continuation slides, with the default layout. */
function rest(entries: readonly Entry[], pager: Pager, ctx: Context): Pager {
  const rows = rowsOf(entries, ctx);
  if (rows.length === 0) return pager;
  rows[0]!.breakBefore = true;
  return paged(rows, pager);
}

/** Pages a section as usual; this is also the fallback when a template's condition is not met. */
export const paginate = (entries: readonly Entry[], ctx: Context): Pager =>
  paged(rowsOf(entries, ctx), new Pager(ctx));

function cover(entries: readonly Entry[], ctx: Context, meta: ParsedDocument["meta"]): Pager {
  const lines = [meta.subtitle, meta.author, meta.confidentiality].filter(
    (text) => presentText(text) !== undefined,
  ).length;
  const headerHeight = COVER_TITLE_PX + (lines + (meta.period ? 1 : 0)) * COVER_LINE_PX;
  return paged(rowsOf(entries, ctx), new Pager(ctx, { headerHeight }));
}

/** The first child takes the whole area; a table there is split as usual. */
function hero(entries: readonly Entry[], ctx: Context): Pager | false {
  const index = entries.findIndex(isBlock);
  if (index < 0) return false;
  const first = entries[index] as Block;
  const node = resolveNode(first.node, ctx.selection ?? {});
  if (!node) return false;
  const pager = new Pager(ctx);
  const cell = { node, x: 0, width: CONTENT_WIDTH_PX, atomic: true };
  const row: Row = { cells: [cell], headings: [], breakBefore: false };
  if (splittable(row, ctx)) pager.add(row);
  else {
    const { total } = rowHeight(row, ctx);
    const height = Math.max(total, CONTENT_HEIGHT_PX);
    pager.put(
      [
        {
          node,
          x: 0,
          y: 0,
          width: CONTENT_WIDTH_PX,
          height,
          headings: [],
          ...(total > CONTENT_HEIGHT_PX ? { overflow: true } : {}),
        },
      ],
      height,
    );
  }
  return rest(entries.slice(index + 1), pager, ctx);
}

/** First child in the left half, the others stacked in the right half. */
function twoColumn(entries: readonly Entry[], ctx: Context): Pager | false {
  const index = entries.findIndex(isBlock);
  const others = entries.slice(index + 1);
  if (index < 0 || !others.some(isBlock)) return false;
  const left = resolveNode((entries[index] as Block).node, ctx.selection ?? {});
  if (!left) return false;
  const pager = new Pager(ctx);

  // The right column first: what fits next to the left one.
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
      const y = end + (end > 0 ? GAP_PX : 0);
      end = y + rowHeight(row, ctx).total;
      return { row, y };
    });
    if (end > CONTENT_HEIGHT_PX || rows.some((r, i) => i > 0 && r.breakBefore)) break;
    right.push(...placed);
    used = end;
  }

  const putRight = () => {
    for (const { row, y } of right) {
      const { heading, heights } = rowHeight(row, ctx);
      pager.drafts[0]!.items.push(
        ...row.cells.map((cell, i) => ({
          node: cell.node,
          x: cell.x,
          y: y + heading,
          width: cell.width,
          height: heights[i]!,
          headings: row.headings,
          ...wholeTable(cell.node, ctx),
        })),
      );
    }
  };

  const facts = factsOf(left, ctx);
  if (facts) {
    pager.table({ node: left, x: 0, width: HALF_WIDTH_PX, atomic: true }, [], facts);
    // The parts after the first use the full width.
    for (const draft of pager.drafts.slice(1))
      for (const item of draft.items) item.width = CONTENT_WIDTH_PX;
  } else {
    const row: Row = {
      cells: [{ node: left, x: 0, width: HALF_WIDTH_PX, atomic: true }],
      headings: [],
      breakBefore: false,
    };
    pager.add(row);
  }
  putRight();
  const first = pager.drafts[0]!;
  first.used = Math.max(first.used, used);
  first.rows = 2;
  return rest(others.slice(next), pager, ctx);
}

/** The first `kpi_grid` on top across the width, the rest below. */
function kpiChart(entries: readonly Entry[], ctx: Context): Pager | false {
  const index = entries.findIndex(
    (e) => isBlock(e) && e.node.status === "ok" && e.node.block.type === "kpi_grid",
  );
  if (index < 0) return false;
  const kpi = { ...(entries[index] as Block), full: true };
  return paginate([kpi, ...entries.filter((_, i) => i !== index)], ctx);
}

export function applyTemplate(
  template: SlideTemplate,
  section: OkBlockNode,
  ctx: Context,
  meta: ParsedDocument["meta"],
): Pager | false {
  const entries = sequence(section.children);
  switch (template) {
    case "cover":
      return cover(entries, ctx, meta);
    case "hero":
      return hero(entries, ctx);
    case "two-column":
      return twoColumn(entries, ctx);
    case "kpi-chart":
      return kpiChart(entries, ctx);
    default:
      return false;
  }
}
