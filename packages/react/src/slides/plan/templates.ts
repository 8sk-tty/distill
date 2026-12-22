// The four section templates (m4.md §3.3). Each returns false when its condition is not met.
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
  factsOf,
  place,
  rowHeight,
  Rows,
  splittable,
  wholeTable,
  type Context,
  type Row,
} from "./rows.ts";
import { textHeight } from "./text.ts";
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

function cover(
  entries: readonly Entry[],
  section: OkBlockNode,
  ctx: Context,
  meta: ParsedDocument["meta"],
): Pager {
  const title = presentText(section.block.title) ?? meta.title;
  const texts = [meta.subtitle, meta.author, meta.confidentiality].flatMap(
    (text) => presentText(text) ?? [],
  );
  const headerHeight =
    textHeight([title], CONTENT_WIDTH_PX, COVER_TITLE_FONT_PX, COVER_TITLE_PX) +
    textHeight(texts, CONTENT_WIDTH_PX, COVER_FONT_PX, COVER_LINE_PX) +
    (meta.period ? COVER_LINE_PX : 0);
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
  const row: Row = { cells: [cell], headings: [], footers: [], gap: GAP_PX, breakBefore: false };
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
          footers: [],
          footerHeight: 0,
          ...(total > CONTENT_HEIGHT_PX ? { overflow: true } : {}),
        },
      ],
      height,
      GAP_PX,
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
      const y = end + (end > 0 ? row.gap : 0);
      end = y + rowHeight(row, ctx).total;
      return { row, y };
    });
    if (end > CONTENT_HEIGHT_PX || rows.some((r, i) => i > 0 && r.breakBefore)) break;
    right.push(...placed);
    used = end;
  }

  const putRight = () => {
    for (const { row, y } of right) {
      const { heading, heights, footer } = rowHeight(row, ctx);
      pager.drafts[0]!.items.push(
        ...row.cells.map((cell, i) => ({
          node: cell.node,
          x: cell.x,
          y: y + heading,
          width: cell.width,
          height: heights[i]!,
          headings: row.headings,
          footers: row.footers,
          footerHeight: footer,
          ...wholeTable(cell.node, cell.width, ctx),
        })),
      );
    }
  };

  const leftRow: Row = {
    cells: [{ node: left, x: 0, width: HALF_WIDTH_PX, atomic: true }],
    headings: [],
    footers: [],
    gap: GAP_PX,
    breakBefore: false,
  };
  const facts = factsOf(left, ctx);
  if (facts) {
    pager.table(leftRow, facts);
    // The parts after the first use the full width.
    for (const draft of pager.drafts.slice(1))
      for (const item of draft.items) item.width = CONTENT_WIDTH_PX;
  } else pager.add(leftRow);
  putRight();
  const first = pager.drafts[0]!;
  first.used = Math.max(first.used, used);
  first.rows = 2;
  return rest(others.slice(next), pager, ctx);
}

/** The first `kpi_grid` on top across the width, the rest below. */
function kpiChart(entries: readonly Entry[], ctx: Context): Pager | false {
  const grid = entries.filter(isBlock).find((entry) => {
    const node = resolveNode(entry.node, ctx.selection ?? {});
    return node?.status === "ok" && node.block.type === "kpi_grid";
  });
  if (!grid) return false;
  // Breaks before the first block do nothing: dropped before the grid moves in front of them.
  const others = entries.slice(entries.findIndex(isBlock)).filter((entry) => entry !== grid);
  return paginate([{ ...grid, full: true }, ...others], ctx);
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
      return cover(entries, section, ctx, meta);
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
