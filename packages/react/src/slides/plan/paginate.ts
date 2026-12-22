// Packs the rows of one group into slides, splitting tables by rows.
import type { OkBlockNode } from "@8sk-tty/distill-schema";
import { ROW_HEIGHT_PX } from "../../internal/constants.ts";
import { CONTENT_HEIGHT_PX, GAP_PX, TITLE_AREA_PX } from "./constants.ts";
import {
  factsOf,
  headingsHeight,
  rowHeight,
  splittable,
  tableParts,
  type Cell,
  type Context,
  type Row,
  wholeTable,
} from "./rows.ts";
import type { PlannedItem, TableFacts } from "./types.ts";

const MIN_ROWS = 3;

export const areaHeight = (titleArea: boolean): number =>
  titleArea ? CONTENT_HEIGHT_PX : CONTENT_HEIGHT_PX + TITLE_AREA_PX;

interface Draft {
  titleArea: boolean;
  items: PlannedItem[];
  /** Height in use. */
  used: number;
  rows: number;
}

export class Pager {
  readonly drafts: Draft[] = [];

  constructor(
    private readonly ctx: Context,
    /** A cover starts below its own heading, without a title area. */
    cover?: { headerHeight: number },
  ) {
    this.drafts.push({
      titleArea: !cover,
      items: [],
      used: cover?.headerHeight ?? 0,
      rows: 0,
    });
  }

  private get current(): Draft {
    return this.drafts[this.drafts.length - 1]!;
  }

  private get space(): number {
    const { titleArea, used } = this.current;
    return areaHeight(titleArea) - used - (used > 0 ? GAP_PX : 0);
  }

  next(): void {
    this.drafts.push({ titleArea: true, items: [], used: 0, rows: 0 });
  }

  /** Adds cells as one row; `heading` is already part of `total`. */
  put(cells: PlannedItem[], total: number): void {
    const draft = this.current;
    const top = draft.used + (draft.used > 0 ? GAP_PX : 0);
    for (const item of cells) {
      item.y += top;
      draft.items.push(item);
    }
    draft.used = top + total;
    draft.rows++;
  }

  add(row: Row): void {
    if (row.breakBefore && this.current.rows > 0) this.next();
    if (splittable(row, this.ctx)) {
      this.table(row.cells[0]!, row.headings, factsOf(row.cells[0]!.node, this.ctx)!);
      return;
    }
    const { heading, heights, total } = rowHeight(row, this.ctx);
    if (total > this.space && this.current.used > 0) this.next();
    const area = areaHeight(this.current.titleArea);
    this.put(
      row.cells.map((cell, i) => ({
        node: cell.node,
        x: cell.x,
        y: heading,
        width: cell.width,
        height: heights[i]!,
        headings: row.headings,
        ...wholeTable(cell.node, this.ctx),
        ...(heading + heights[i]! > area ? { overflow: true } : {}),
      })),
      total,
    );
  }

  /**
   * Places a table, divided by rows when it does not fit one slide: at least 3 rows on each, the
   * total row and the omitted count on the last only.
   */
  table(cell: Cell, headings: OkBlockNode[], facts: TableFacts): void {
    const node = cell.node as OkBlockNode;
    const { chrome, footer, showTotal, totalHidden } = tableParts(node, facts);
    const headingHeight = headingsHeight(headings, cell.width, this.ctx);
    const count = facts.rows;
    const whole = chrome + Math.max(count, 1) * ROW_HEIGHT_PX + footer;
    if (headingHeight + whole > this.space && this.current.used > 0) {
      const fitsAlone = headingHeight + whole <= CONTENT_HEIGHT_PX;
      const first = Math.floor((this.space - headingHeight - chrome) / ROW_HEIGHT_PX);
      if (fitsAlone || first < Math.min(MIN_ROWS, count)) this.next();
    }

    let start = 0;
    for (;;) {
      const above = start === 0 ? headingHeight : 0;
      const left = count - start;
      const space = this.space - above;
      let take = left;
      let last = chrome + Math.max(left, 1) * ROW_HEIGHT_PX + footer <= space;
      let overflow = false;
      if (!last) {
        take = Math.min(Math.floor((space - chrome) / ROW_HEIGHT_PX), left);
        if (left - take < MIN_ROWS) take = left - MIN_ROWS;
        if (take < Math.min(MIN_ROWS, left)) {
          if (this.current.used > 0) {
            this.next();
            continue;
          }
          take = Math.min(MIN_ROWS, left);
          overflow = true;
        }
        last = take >= left;
        if (last) overflow = true;
      }
      const height = chrome + Math.max(take, 1) * ROW_HEIGHT_PX + (last ? footer : 0);
      this.put(
        [
          {
            node,
            x: cell.x,
            y: above,
            width: cell.width,
            height,
            headings: start === 0 ? headings : [],
            table: {
              start,
              end: start + take,
              last,
              showTotal: last && showTotal,
              totalHidden,
              omitted: last ? facts.omitted : 0,
            },
            ...(overflow ? { overflow } : {}),
          },
        ],
        above + height,
      );
      if (last) return;
      start += take;
      this.next();
    }
  }

  /** A chart row alone on its slide reaches the bottom. */
  expandCharts(): void {
    for (const draft of this.drafts) {
      if (draft.rows !== 1) continue;
      for (const item of draft.items)
        if (item.node.status === "ok" && item.node.block.type === "chart")
          item.height = Math.max(item.height, areaHeight(draft.titleArea) - item.y);
    }
  }
}
