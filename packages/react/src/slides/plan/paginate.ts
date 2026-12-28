// Packs the rows of one group into slides, splitting tables and repeats by rows.
import type { OkBlockNode } from "@8sk-tty/distill-schema";
import { ROW_HEIGHT_PX } from "../../internal/constants.ts";
import { CONTENT_HEIGHT_PX, TITLE_AREA_PX } from "./constants.ts";
import {
  cellNotes,
  factsOf,
  fitReplicaTables,
  footersHeight,
  headingsHeight,
  largestCaps,
  recordCaps,
  itemsOf,
  controlsHeight,
  recordRows,
  drawnAround,
  repeatLayout,
  repeatPartHeight,
  rowHeight,
  splittable,
  tableBodyHeight,
  tableParts,
  type Cell,
  type Context,
  type RepeatLayout,
  type Row,
} from "./rows.ts";
import { openRow } from "./open.ts";
import type { PlannedItem, TableFacts } from "./types.ts";

const MIN_ROWS = 3;

/** The controls drawn with the part that starts at `start`. */
const switchesAt = (cell: Cell, start: number) =>
  start === 0 ? cell.switches : cell.switches.filter((s) => !cell.once?.includes(s));

/** The content area of a slide; `head` is what controls above its heading take. */
export const areaHeight = (titleArea: boolean, head = 0): number =>
  (titleArea ? CONTENT_HEIGHT_PX : CONTENT_HEIGHT_PX + TITLE_AREA_PX) - head;

/**
 * The width the parts of a repeat take after the first slide, when it is not their own, and the
 * layout of the replicas at it.
 */
export interface Widen {
  width: number;
  layout(): RepeatLayout;
}

interface Draft {
  titleArea: boolean;
  /** Taken by the controls above the heading. */
  head: number;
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
    /** What the controls above the section's heading take off the first slide. */
    head = 0,
    /** Once this many slides hold something, nothing more is laid out (`limits.maxSlides`). */
    private readonly budget = Number.POSITIVE_INFINITY,
  ) {
    this.drafts.push({
      titleArea: !cover,
      head,
      items: [],
      used: cover?.headerHeight ?? 0,
      rows: 0,
    });
  }

  private get current(): Draft {
    return this.drafts[this.drafts.length - 1]!;
  }

  /** The slides before the last one of the budget are complete: what follows changes none of them. */
  private get full(): boolean {
    const { length } = this.drafts;
    return length > this.budget || (length === this.budget && this.current.items.length > 0);
  }

  /** What is left under a row placed `gap` below the last one. */
  private space(gap: number): number {
    const { titleArea, head, used } = this.current;
    return areaHeight(titleArea, head) - used - (used > 0 ? gap : 0);
  }

  next(): void {
    this.drafts.push({ titleArea: true, head: 0, items: [], used: 0, rows: 0 });
  }

  /** Adds cells as one row; headings and footers are already part of `total`. */
  put(cells: PlannedItem[], total: number, gap: number): void {
    const draft = this.current;
    const top = draft.used + (draft.used > 0 ? gap : 0);
    for (const item of cells) {
      item.y += top;
      draft.items.push(item);
    }
    draft.used = top + total;
    draft.rows++;
  }

  /** Whether a row is higher than a slide of its own, its replica tables cut as far as they go. */
  private tooHigh(row: Row): boolean {
    const space = this.current.used > 0 ? CONTENT_HEIGHT_PX : this.space(row.gap);
    const probe = { ...this.ctx, replicaHeights: undefined, replicaRows: undefined };
    if (rowHeight(row, probe).total <= space) return false;
    return rowHeight(row, fitReplicaTables(row, space, probe).ctx).total > space;
  }

  add(row: Row, widen?: Widen): void {
    if (this.full) return;
    if (row.breakBefore && this.current.rows > 0) this.next();
    if (splittable(row, this.ctx)) {
      const { node, width } = row.cells[0]!;
      const facts = factsOf(node, this.ctx);
      if (facts) this.table(row, facts);
      else this.repeat(row, repeatLayout(node, width, this.ctx)!, widen);
      return;
    }
    // Laid out again before it starts a slide, so that its first part can use the room left.
    const opened = this.tooHigh(row) ? openRow(row, this.ctx) : undefined;
    if (opened) {
      for (const inner of opened) this.add(inner);
      return;
    }
    let { total } = rowHeight(row, this.ctx);
    if (total > this.space(row.gap) && this.current.used > 0) this.next();
    const area = areaHeight(this.current.titleArea, this.current.head);
    const fitted = fitReplicaTables(row, this.space(row.gap), this.ctx);
    if (fitted.cut.size > 0) total = rowHeight(row, fitted.ctx).total;
    this.put(
      itemsOf(row, fitted.ctx).map((item) => {
        const clipped = item.y + item.height + item.footerHeight > area;
        if (!clipped && !fitted.cut.has(item.node)) return item;
        return { ...item, overflow: true, ...(clipped ? { clipped } : {}) };
      }),
      total,
      row.gap,
    );
  }

  /**
   * Places a table, divided by rows when it does not fit one slide: at least 3 rows on each, the
   * total row, the omitted count and the notes of its wrappers on the last only.
   */
  table(row: Row, facts: TableFacts): void {
    const { headings, gap } = row;
    const cell = row.cells[0]!;
    const node = cell.node as OkBlockNode;
    const parts = tableParts(node, facts, cell.width, this.ctx);
    const { showTotal, totalHidden } = parts;
    // A switch's control is drawn with every part; that of an opened container on the first.
    const chromeAt = (start: number) => parts.chrome + controlsHeight(switchesAt(cell, start));
    const below = cellNotes(cell.footers, cell.width) + footersHeight(row.footers);
    const footer = parts.footer + below;
    const headingHeight = headingsHeight(headings, this.ctx);
    const count = facts.rows;
    const whole = chromeAt(0) + tableBodyHeight(facts, count, cell.width) + footer;
    if (headingHeight + whole > this.space(gap) && this.current.used > 0) {
      const fitsAlone = headingHeight + whole <= CONTENT_HEIGHT_PX;
      const first = Math.floor((this.space(gap) - headingHeight - chromeAt(0)) / ROW_HEIGHT_PX);
      if (fitsAlone || first < Math.min(MIN_ROWS, count)) this.next();
    }

    let start = 0;
    for (;;) {
      const above = start === 0 ? headingHeight : 0;
      const chrome = chromeAt(start);
      const left = count - start;
      const space = this.space(gap) - above;
      let take = left;
      let last = chrome + tableBodyHeight(facts, left, cell.width) + footer <= space;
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
          overflow = chrome + take * ROW_HEIGHT_PX > space;
        }
        last = take >= left;
        if (last) overflow = true;
      }
      const height = chrome + tableBodyHeight(facts, take, cell.width) + (last ? parts.footer : 0);
      this.put(
        [
          {
            node,
            x: cell.x,
            y: above,
            width: cell.width,
            height,
            headings: start === 0 ? headings.map((h) => h.node) : [],
            headingHeight: above,
            footers: last ? [...cell.footers, ...row.footers.map((f) => f.node)] : [],
            ...drawnAround(
              { ...cell, switches: switchesAt(cell, start) },
              start === 0 ? headings : [],
              last ? row.footers : [],
            ),
            footerHeight: last ? below : 0,
            table: {
              start,
              end: start + take,
              last,
              showTotal: last && showTotal,
              totalHidden,
              omitted: last ? facts.omitted : 0,
            },
            ...(overflow ? { overflow, clipped: overflow } : {}),
          },
        ],
        above + height + (last ? below : 0),
        gap,
      );
      if (last || this.full) return;
      start += take;
      this.next();
    }
  }

  /**
   * Places a repeat, divided at replica rows when it does not fit one slide: its omitted line and
   * the notes of its wrappers on the last part only. A row higher than a slide draws the table rows
   * that fit (a replica's table is not divided); what is still too high is clipped. With `widen`, the
   * parts after the first slide take that width, their rows laid out again for it.
   */
  private repeat(row: Row, own: RepeatLayout, widen?: Widen): void {
    const { headings, gap } = row;
    const cell = row.cells[0]!;
    const controlAt = (start: number) => controlsHeight(switchesAt(cell, start));
    const belowAt = (width: number) => cellNotes(cell.footers, width) + footersHeight(row.footers);
    let layout = own;
    let width = cell.width;
    let below = belowAt(width);
    const headingHeight = headingsHeight(headings, this.ctx);
    // The same at every width: the columns are the repeat's.
    const count = own.rows.length;
    const partHeight = (start: number, end: number) =>
      controlAt(start) + repeatPartHeight(layout, start, end);
    const whole = headingHeight + partHeight(0, count) + below;
    if (whole > this.space(gap) && this.current.used > 0) {
      const fitsAlone = whole <= CONTENT_HEIGHT_PX;
      if (fitsAlone || headingHeight + partHeight(0, 1) > this.space(gap)) this.next();
    }

    let start = 0;
    for (;;) {
      if (widen && width !== widen.width && this.drafts.length > 1) {
        width = widen.width;
        layout = widen.layout();
        recordRows(layout, this.ctx, start);
        below = belowAt(width);
      }
      const above = start === 0 ? headingHeight : 0;
      const space = this.space(gap) - above;
      let end = count;
      if (partHeight(start, end) + below > space) {
        end = count - 1;
        while (end > start && partHeight(start, end) > space) end--;
        if (end === start) {
          if (this.current.used > 0) {
            this.next();
            continue;
          }
          end = start + 1;
        }
      }
      const last = end === count;
      let height = partHeight(start, end);
      let cut = false;
      // One row alone on its slide and still too high.
      if (end === start + 1 && height + (last ? below : 0) > space) {
        const room = space - (height - layout.rows[start]!) - (last ? below : 0);
        const fitted = this.fitRow(cell.node as OkBlockNode, width, start, room);
        if (fitted !== undefined) {
          layout = { ...layout, rows: layout.rows.map((h, i) => (i === start ? fitted : h)) };
          recordRows(layout, this.ctx, start);
          height = partHeight(start, end);
          cut = true;
        }
      }
      const clipped = height + (last ? below : 0) > space;
      const overflow = cut || clipped;
      const range = {
        start: start * layout.columns,
        end: Math.min(end * layout.columns, layout.replicas.length),
        last,
      };
      this.put(
        [
          {
            node: cell.node,
            x: cell.x,
            y: above,
            width,
            height,
            headings: start === 0 ? headings.map((h) => h.node) : [],
            headingHeight: above,
            footers: last ? [...cell.footers, ...row.footers.map((f) => f.node)] : [],
            ...drawnAround(
              { ...cell, switches: switchesAt(cell, start) },
              start === 0 ? headings : [],
              last ? row.footers : [],
            ),
            footerHeight: last ? below : 0,
            ...(start === 0 && last ? {} : { replicas: range }),
            ...(overflow ? { overflow } : {}),
            ...(clipped ? { clipped } : {}),
          },
        ],
        above + height + (last ? below : 0),
        gap,
      );
      if (last || this.full) return;
      start = end;
      this.next();
    }
  }

  /**
   * Cuts the tables of replica row `index` to the rows that let it fit in `room`, and returns its new
   * height; undefined when that does not help.
   */
  private fitRow(
    node: OkBlockNode,
    width: number,
    index: number,
    room: number,
  ): number | undefined {
    const probe = { ...this.ctx, replicaHeights: undefined };
    const layoutAt = (at: Partial<Context>) => repeatLayout(node, width, { ...probe, ...at })!;
    const { replicas, columns } = layoutAt({});
    const row = replicas.slice(index * columns, (index + 1) * columns);
    const caps = largestCaps(row, this.ctx, (at) => layoutAt(at).rows[index]! <= room);
    if (!caps || !recordCaps(row, caps, this.ctx)) return undefined;
    return layoutAt({ replicaCaps: caps }).rows[index];
  }

  /** A chart row alone on its slide reaches the bottom, less the space for its footers. */
  expandCharts(): void {
    for (const draft of this.drafts) {
      if (draft.rows !== 1) continue;
      for (const item of draft.items)
        if (item.node.status === "ok" && item.node.block.type === "chart")
          item.height = Math.max(
            item.height,
            areaHeight(draft.titleArea, draft.head) - item.y - item.footerHeight,
          );
    }
  }
}
