// Pure helpers of the table block (tested in test/blocks-table-logic.test.ts).
import { DOM_ROW_MARGIN, OVERSCAN_ROWS, ROW_HEIGHT_PX, VIRTUALIZE_ABOVE_ROWS } from "../../internal/constants.ts";
import type { Column, DatasetState, RowState, SettleStatus, SortSpec } from "../../types.ts";

/** Displayed columns: `props.columns` (already sanitized) in that order, else every data column. */
export function displayedColumns(selected: readonly string[] | undefined, available: readonly Column[]): Column[] {
  if (!selected || selected.length === 0) return [...available];
  const byKey = new Map(available.map((c) => [c.key, c] as const));
  const out: Column[] = [];
  for (const key of selected) {
    const column = byKey.get(key);
    if (column) out.push(column);
  }
  return out;
}

// ---------------------------------------------------------------------------------------
// Sort
// ---------------------------------------------------------------------------------------

/** Header click: none -> asc -> desc -> none for that column; a single-column sort replaces the spec. */
export function nextSort(current: readonly SortSpec[], field: string): SortSpec[] {
  const dir = current.find((s) => s.field === field)?.dir;
  if (dir === undefined) return [{ field, dir: "asc" }];
  if (dir === "asc") return [{ field, dir: "desc" }];
  return [];
}

export function ariaSortFor(sort: readonly SortSpec[], field: string): "ascending" | "descending" | "none" {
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

/** Rows that fit a viewport when it starts exactly on a row boundary (a partly visible row counts). */
export function visibleRowCount(viewportHeight: number): number {
  return viewportHeight > 0 ? Math.ceil(viewportHeight / ROW_HEIGHT_PX) : 0;
}

/**
 * Rendered row indexes for the visible range [startIndex, endIndex] (both inclusive, as TanStack
 * Virtual reports them). Overscan is `OVERSCAN_ROWS` on each side, then the count is capped at
 * `(endIndex - startIndex) + DOM_ROW_MARGIN`. A scroll offset that is not a multiple of the row
 * height lets `ceil(viewport / H) + 1` rows intersect the viewport; plain overscan would then
 * render one row more than `visible + DOM_ROW_MARGIN`. The cap trims one trailing overscan row.
 */
export function extractRowIndexes(range: { startIndex: number; endIndex: number; count: number }): number[] {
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
export function windowRows(input: { scrollTop: number; viewportHeight: number; total: number }): {
  start: number;
  end: number;
  paddingTop: number;
  paddingBottom: number;
} {
  const { viewportHeight, total } = input;
  if (total <= 0) return { start: 0, end: 0, paddingTop: 0, paddingBottom: 0 };
  if (viewportHeight <= 0) return { start: 0, end: 0, paddingTop: 0, paddingBottom: total * ROW_HEIGHT_PX };
  const maxTop = Math.max(0, total * ROW_HEIGHT_PX - viewportHeight);
  const top = Math.min(Math.max(0, input.scrollTop), maxTop);
  const first = Math.min(total - 1, Math.floor(top / ROW_HEIGHT_PX));
  const last = Math.max(first, Math.min(total - 1, Math.ceil((top + viewportHeight) / ROW_HEIGHT_PX) - 1));
  const indexes = extractRowIndexes({ startIndex: first, endIndex: last, count: total });
  const start = indexes[0] ?? 0;
  const end = (indexes.at(-1) ?? -1) + 1;
  return { start, end, paddingTop: start * ROW_HEIGHT_PX, paddingBottom: (total - end) * ROW_HEIGHT_PX };
}

/** [start, end) to hand to `ensureRange` for the rendered row indexes; null when nothing is rendered. */
export function requestRangeFor(indexes: readonly number[], total: number): [number, number] | null {
  const first = indexes[0];
  const last = indexes.at(-1);
  if (first === undefined || last === undefined || total <= 0) return null;
  const end = Math.min(total, last + 1);
  return first < end ? [first, end] : null;
}

/** Asks the data layer for the rendered rows. Returns the range it asked for (null: nothing to ask). */
export function requestRows(ensureRange: (start: number, end: number) => void, indexes: readonly number[], total: number): [number, number] | null {
  const range = requestRangeFor(indexes, total);
  if (range) ensureRange(range[0], range[1]);
  return range;
}

// ---------------------------------------------------------------------------------------
// Settle
// ---------------------------------------------------------------------------------------

/**
 * Status the table reports, or undefined while it is not final yet.
 * `firstRange` = row states of the first range a ref table asked for (never changes on scroll).
 */
export function decideSettle(data: DatasetState | undefined, firstRange?: readonly RowState[]): SettleStatus | undefined {
  if (data === undefined) return "error";
  if (data.status === "error") return "error";
  if (data.kind === "inline") return data.status === "empty" ? "empty" : "success";
  if (data.kind === "print") {
    if (data.status === "loading") return undefined;
    if (data.status === "empty" || (data.total === 0 && data.rows.length === 0)) return "empty";
    return data.rows.length > 0 || data.omitted > 0 ? "success" : "empty";
  }
  if (data.status === "loading") return undefined;
  if (data.status === "empty") return "empty";
  if (!firstRange || firstRange.length === 0) return undefined;
  if (firstRange.some((r) => r.state === "pending")) return undefined;
  return firstRange.some((r) => r.state === "failed") ? "error" : "success";
}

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
  kind: string;
  /** The data status: a table going back to "loading" (or ready -> empty) starts a new latch. */
  status: string;
}): string {
  return JSON.stringify([input.dataset ?? null, input.sort, input.mode, input.target, input.tier, input.kind, input.status]);
}
