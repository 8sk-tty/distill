// Pure helpers of the table block (tested in test/blocks-table-logic.test.ts).
import {
  CARD_BORDER_PX,
  CARD_GAP_PX,
  CARD_LIST_MAX_HEIGHT_PX,
  CARD_PADDING_PX,
  INITIAL_REQUEST_END,
} from "./constants.ts";
import { CONTENT_WIDTH_PX, HALF_WIDTH_PX, PAIR_GAP_PX } from "../../internal/geometry.ts";
import type { SpanWidth } from "../../internal/contracts.ts";
import {
  DOM_ROW_MARGIN,
  OVERSCAN_ROWS,
  ROW_HEIGHT_PX,
  VIRTUALIZE_ABOVE_ROWS,
} from "../../internal/constants.ts";
import { sparklineColumn, sparklineOf, type SparklineSpec } from "./sparkline/column.ts";
import type { Column, DatasetState, RowState, SettleStatus, SortSpec } from "../../types.ts";

/**
 * Displayed columns: `props.columns` (already sanitized) in that order, else every available column.
 * `available` is `data.columns`, which the data layer already narrows to the transform's `pick`, so
 * a table without `props.columns` shows exactly the picked columns (A-3).
 *
 * A sparkline (m4.md §3.10) sits where `props.columns` names its key; without `props.columns` the
 * sparklines go last, in written order, and the columns they read are not shown. `described` is every
 * column of the dataset (their formats); a data column wins over a sparkline with the same key.
 */
export function displayedColumns(
  selected: readonly string[] | undefined,
  available: readonly Column[],
  sparklines: readonly SparklineSpec[] = [],
  described: readonly Column[] = available,
): Column[] {
  const byKey = new Map(available.map((c) => [c.key, c] as const));
  const figures = sparklines
    .filter((spec) => !byKey.has(spec.key))
    .map((spec) => sparklineColumn(spec, described));
  if (!selected || selected.length === 0) {
    const sources = new Set(figures.flatMap((f) => f.sparkline.columns.map((c) => c.key)));
    return [...available.filter((c) => !sources.has(c.key)), ...figures];
  }
  for (const figure of figures) byKey.set(figure.key, figure);
  const out: Column[] = [];
  for (const key of selected) {
    const column = byKey.get(key);
    if (column) out.push(column);
  }
  return out;
}

/** `props.frozenColumns` against the displayed columns: at least one column always scrolls. */
export function frozenColumnCount(requested: number | undefined, displayed: number): number {
  return Math.max(0, Math.min(requested ?? 0, displayed - 1));
}

// ---------------------------------------------------------------------------------------
// Sort
// ---------------------------------------------------------------------------------------

/**
 * Whether the screen offers a sort control for the column (header button, card select). Not for a sparkline, and
 * not for `sortable: false`. That removes the control, not the information: a sort already applied to such a
 * column still shows, as `aria-sort` and an arrow in the header and as the card select's value (m10-rc2.md §3.3).
 */
export function canSortBy(column: Column): boolean {
  return column.sortable !== false && !sparklineOf(column);
}

/** Header click: none -> asc -> desc -> none for that column; a single-column sort replaces the spec. */
export function nextSort(current: readonly SortSpec[], field: string): SortSpec[] {
  const dir = current.find((s) => s.field === field)?.dir;
  if (dir === undefined) return [{ field, dir: "asc" }];
  if (dir === "asc") return [{ field, dir: "desc" }];
  return [];
}

export function ariaSortFor(
  sort: readonly SortSpec[],
  field: string,
): "ascending" | "descending" | "none" {
  const dir = sort.find((s) => s.field === field)?.dir;
  return dir === "asc" ? "ascending" : dir === "desc" ? "descending" : "none";
}

// ---------------------------------------------------------------------------------------
// Virtual rows
// ---------------------------------------------------------------------------------------

/** Inline tables switch to virtual rows above the threshold; ref tables are always virtual. */
export function shouldVirtualize(kind: "inline" | "ref", total: number): boolean {
  return kind === "ref" || total > VIRTUALIZE_ABOVE_ROWS;
}

/**
 * Whether the table reports `reportSettled` itself (the registry's `async` for the table). Ref and
 * print tables always do. A virtualised inline table can be waiting for the host scroll element
 * (`awaitsScrollElement`: a skeleton, no settle), so it must hold readiness back too; a small inline
 * table has nothing to wait for and the frame settles it after its first commit.
 */
export function tableSettlesItself(data: DatasetState | undefined): boolean {
  if (data?.kind === "ref" || data?.kind === "print") return true;
  return data?.kind === "inline" && shouldVirtualize("inline", data.rows.length);
}

/** Rows that fit a viewport when it starts exactly on a row boundary (a partly visible row counts). */
export function visibleRowCount(viewportHeight: number, rowHeight = ROW_HEIGHT_PX): number {
  return viewportHeight > 0 ? Math.ceil(viewportHeight / rowHeight) : 0;
}

/**
 * Rendered row indexes for the visible range [startIndex, endIndex] (both inclusive, as TanStack
 * Virtual reports them). Overscan is `OVERSCAN_ROWS` on each side, then the count is capped at
 * `(endIndex - startIndex) + DOM_ROW_MARGIN`. A scroll offset that is not a multiple of the row
 * height lets `ceil(viewport / H) + 1` rows intersect the viewport; plain overscan would then
 * render one row more than `visible + DOM_ROW_MARGIN`. The cap trims one trailing overscan row.
 */
export function extractRowIndexes(range: {
  startIndex: number;
  endIndex: number;
  count: number;
}): number[] {
  const { startIndex, endIndex, count } = range;
  if (count <= 0) return [];
  const start = Math.max(0, startIndex - OVERSCAN_ROWS);
  let end = Math.min(count - 1, endIndex + OVERSCAN_ROWS);
  const cap = endIndex - startIndex + DOM_ROW_MARGIN;
  if (end - start + 1 > cap) end = start + cap - 1;
  const out: number[] = [];
  for (let i = start; i <= end; i++) out.push(i);
  return out;
}

/** The same windowing as a function of the scroll position (used by tests and as the reference). */
export function windowRows(input: {
  scrollTop: number;
  viewportHeight: number;
  total: number;
  rowHeight?: number;
}): {
  start: number;
  end: number;
  paddingTop: number;
  paddingBottom: number;
} {
  const { viewportHeight, total, rowHeight = ROW_HEIGHT_PX } = input;
  if (total <= 0) return { start: 0, end: 0, paddingTop: 0, paddingBottom: 0 };
  if (viewportHeight <= 0)
    return { start: 0, end: 0, paddingTop: 0, paddingBottom: total * rowHeight };
  const maxTop = Math.max(0, total * rowHeight - viewportHeight);
  const top = Math.min(Math.max(0, input.scrollTop), maxTop);
  const first = Math.min(total - 1, Math.floor(top / rowHeight));
  const last = Math.max(
    first,
    Math.min(total - 1, Math.ceil((top + viewportHeight) / rowHeight) - 1),
  );
  const indexes = extractRowIndexes({ startIndex: first, endIndex: last, count: total });
  const start = indexes[0] ?? 0;
  const end = (indexes.at(-1) ?? -1) + 1;
  return {
    start,
    end,
    paddingTop: start * rowHeight,
    paddingBottom: (total - end) * rowHeight,
  };
}

/** [start, end) to hand to `ensureRange` for the rendered row indexes; null when nothing is rendered. */
export function requestRangeFor(
  indexes: readonly number[],
  total: number,
): [number, number] | null {
  const first = indexes[0];
  const last = indexes.at(-1);
  if (first === undefined || last === undefined || total <= 0) return null;
  const end = Math.min(total, last + 1);
  return first < end ? [first, end] : null;
}

/** Asks the data layer for the rendered rows. Returns the range it asked for (null: nothing to ask). */
export function requestRows(
  ensureRange: (start: number, end: number) => void,
  indexes: readonly number[],
  total: number,
): [number, number] | null {
  const range = requestRangeFor(indexes, total);
  if (range) ensureRange(range[0], range[1]);
  return range;
}

// ---------------------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------------------

/** One line per column (the first one is the title), plus padding and border. */
export function cardHeightPx(columnCount: number): number {
  return Math.max(1, columnCount) * ROW_HEIGHT_PX + 2 * (CARD_PADDING_PX + CARD_BORDER_PX);
}

/** Height a virtual card takes in the list: the card and the gap under it. */
export function cardSlotHeightPx(columnCount: number): number {
  return cardHeightPx(columnCount) + CARD_GAP_PX;
}

/** The row count of a dataset, as last known. */
export interface RowCount {
  dataset: string | undefined;
  count: number | undefined;
}

/**
 * The row count to choose the view by. A ref dataset has no total while a new sort loads; the last
 * one of the same dataset stands in then, so the view does not change and change back.
 */
export function knownRowCount(
  last: RowCount | undefined,
  dataset: string | undefined,
  current: number | undefined,
): RowCount {
  if (current === undefined && last !== undefined && last.dataset === dataset) return last;
  return { dataset, count: current };
}

/** Whether every card of the table can be scrolled to (`CARD_LIST_MAX_HEIGHT_PX`). */
export function cardListFits(rowCount: number | undefined, columnCount: number): boolean {
  return (rowCount ?? 0) * cardSlotHeightPx(columnCount) <= CARD_LIST_MAX_HEIGHT_PX;
}

// ---------------------------------------------------------------------------------------
// Settle
// ---------------------------------------------------------------------------------------

/**
 * What the block shows, decided once per view. The rendered body and `decideSettle` both read it,
 * so "the empty message is on screen" and "settled empty" can never disagree.
 * - "loading": skeleton; "error": error message; "empty": `messages.empty`;
 * - "table": a table (rows, or only the omitted line / snapshot note for print).
 */
export type DisplayState = "loading" | "error" | "empty" | "table";

export function displayState(data: DatasetState | undefined): DisplayState {
  if (data === undefined || data.status === "error") return "error";
  if (data.kind === "inline")
    return data.status === "empty" || data.rows.length === 0 ? "empty" : "table";
  if (data.status === "loading") return "loading";
  if (data.kind === "print")
    return data.status === "empty" || (data.total === 0 && data.rows.length === 0)
      ? "empty"
      : "table";
  return data.status === "empty" || !data.total ? "empty" : "table";
}

/**
 * Status the table reports, or undefined while it is not final yet.
 * `visibleRows` = row states of the range a ref table currently renders (not the first one).
 */
export function decideSettle(
  data: DatasetState | undefined,
  visibleRows?: readonly RowState[],
): SettleStatus | undefined {
  const shown = displayState(data);
  // A Ctrl+P snapshot (`complete: false`) never waits: if the first page has not arrived it shows the
  // "not loaded" note and that is final. Only a complete print (the skeleton) waits for its rows.
  if (shown === "loading") return data?.kind === "print" && !data.complete ? "success" : undefined;
  if (shown === "error") return "error";
  if (shown === "empty") return "empty";
  if (data?.kind !== "ref") return "success";
  if (!visibleRows || visibleRows.length === 0) return undefined;
  if (visibleRows.some((r) => r.state === "pending")) return undefined;
  return visibleRows.some((r) => r.state === "failed") ? "error" : "success";
}

/** The latch: the first final status stays until the reset key changes (final, never upgraded). */
export function nextLatch(
  latched: SettleStatus | undefined,
  next: SettleStatus | undefined,
): SettleStatus | undefined {
  return latched ?? next;
}

/** Rows a ref table asks for while it is still "loading" (page 0 holds them). */
export function initialRange(total: number | undefined): [number, number] {
  return [0, Math.min(total ?? INITIAL_REQUEST_END, INITIAL_REQUEST_END)];
}

/**
 * Rows to judge for the settle status: the range rendered now. When the virtualiser produced no
 * range (measured scroll size 0) but the table is ready with rows, the range requested while
 * loading is judged instead, so the block can never wait for a range that will not come.
 */
export function rowsToJudge(
  range: readonly [number, number] | undefined,
  total: number | undefined,
  getRow: (index: number) => RowState,
): RowState[] {
  const [start, end] = range ?? initialRange(total);
  return Array.from({ length: Math.max(0, Math.min(end, total ?? end) - start) }, (_, i) =>
    getRow(start + i),
  );
}

/**
 * Narrow tier with a host scroll container whose ref is not attached yet (`scrollElement === null`):
 * a virtual table has nothing to scroll against, so the block waits (placeholder, no settle).
 * `undefined` means "no host scroller: scroll inside the block".
 */
export function awaitsScrollElement(
  tier: string,
  scrollElement: unknown,
  kind: "inline" | "ref",
  total: number,
): boolean {
  return tier === "narrow" && scrollElement === null && shouldVirtualize(kind, total);
}

/** How the screen table draws its rows: as table rows, or one card per row (`mobile: "cards"`). */
export type TableView = "rows" | "cards";

/**
 * The latch of the reported status resets when this key changes. It uses values, never the `data`
 * object identity (the real data layer may hand out a new object on every page load).
 */
export function settleResetKey(input: {
  dataset: string | undefined;
  sort: readonly SortSpec[];
  mode: string;
  target: string;
  tier: string;
  /** Switching between rows and cards mounts other content, which has to settle again. */
  view: TableView;
  kind: string;
  /** The data status: a table going back to "loading" (or ready -> empty) starts a new latch. */
  status: string;
}): string {
  return JSON.stringify([
    input.dataset ?? null,
    input.sort,
    input.mode,
    input.target,
    input.tier,
    input.view,
    input.kind,
    input.status,
  ]);
}

/**
 * Whether the grace timer for a not-yet-attached host scroll container (`null`) runs. It runs only while the
 * block would actually wait for the element (`awaitsScrollElement`): the narrow tier (medium, wide and print
 * ignore `scrollElement`) and virtual rows on screen. A plain table, a loading one, an empty or failed one
 * and print data never use it, so they must not latch the fallback: once they turn virtual (data arrives,
 * more rows), an element that attached in the meantime has to be used.
 */
export function runsScrollElementGrace(
  tier: string,
  scrollElement: unknown,
  fellBack: boolean,
  data: DatasetState | undefined,
): boolean {
  if (fellBack || scrollElement !== null || data === undefined || data.kind === "print")
    return false;
  if (displayState(data) !== "table") return false;
  return awaitsScrollElement(
    tier,
    scrollElement,
    data.kind,
    data.kind === "ref" ? (data.total ?? 0) : data.rows.length,
  );
}

/**
 * The scroll container a table uses. Once the grace for a not-yet-attached one (`null`) is over
 * (`fellBack`) the table scrolls inside its own block (`undefined`) for the rest of its life, even if the host
 * attaches its element later: switching then would remount the view while the ready latch was already
 * judged against the first one.
 */
export function effectiveScrollElement(
  scrollElement: HTMLElement | null | undefined,
  fellBack: boolean,
): HTMLElement | null | undefined {
  return fellBack ? undefined : scrollElement;
}

/** The width a block gets on the printed A4 portrait page, px (a printed card has no side padding). */
export function printWidthPx(width: SpanWidth): number {
  if (width.kind === "flow") return width.width === "half" ? HALF_WIDTH_PX : CONTENT_WIDTH_PX;
  return Math.floor(((CONTENT_WIDTH_PX + PAIR_GAP_PX) * width.span) / 12 - PAIR_GAP_PX);
}
