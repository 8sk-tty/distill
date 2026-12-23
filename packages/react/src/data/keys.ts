// Value keys for the data layer (T1.4). The frame builds a new request object, `sort` array and
// `setSort` function on every render, so everything is keyed by VALUE, never by identity.
import { DEFAULT_PRINT_MAX_ROWS } from "../internal/constants.ts";
import type { Transform } from "@8sk-tty/distill-schema";
import { filtersKey, type DataRequest } from "../internal/contracts.ts";
import type { SortSpec } from "../types.ts";

export type ConsumerKind = "paged" | "print" | "full";

/** Stable string of an effective sort (order matters; field names cannot collide). */
export function sortKey(sort: readonly SortSpec[]): string {
  return sort.length === 0 ? "" : JSON.stringify(sort.map((s) => [s.field, s.dir]));
}

/**
 * "screen" and "snapshot" share one consumer (a snapshot is a read-only view over the screen
 * consumer, cross-part decision 8); "print" is its own consumer. "full" is a `complete` request
 * that is not for print: it fetches like print, and the resolver still sees "screen".
 */
export function consumerKind(purpose: DataRequest["purpose"], complete?: boolean): ConsumerKind {
  if (purpose === "print") return "print";
  return complete ? "full" : "paged";
}

/**
 * `maxRows` is normalised ONCE here and everywhere it is used (key, fetching, slicing):
 * NaN (or any non-number) → DEFAULT_PRINT_MAX_ROWS, +Infinity stays, negative → 0, fraction → floor.
 */
export function normalizeMaxRows(maxRows: number): number {
  if (typeof maxRows !== "number" || Number.isNaN(maxRows)) return DEFAULT_PRINT_MAX_ROWS;
  if (maxRows === Number.POSITIVE_INFINITY) return maxRows;
  return maxRows > 0 ? Math.floor(maxRows) : 0;
}

/**
 * Identity of one block's data subscription: the user sort, the group key (`sortPrefix`, which
 * changes the row order), the filters, the `transform` (it changes which rows and columns there are) and
 * whether the dataset is read with `request.cursor` (cursor paging has its own pages and its own chain of
 * cursors, so the same block on a page request and on a cursor request must not share a subscription).
 * `maxRows` only matters for print and `complete` requests (it drives fetching). `slides` changes the
 * page size of a `complete` one.
 */
export function consumerKey(request: DataRequest): string {
  const kind = consumerKind(request.purpose, request.complete);
  const normalized = normalizeMaxRows(request.maxRows);
  const max = kind !== "paged" ? (Number.isFinite(normalized) ? String(normalized) : "inf") : "";
  return JSON.stringify([
    kind,
    request.blockId,
    request.datasetKey,
    sortKey(request.sort),
    sortKey(request.sortPrefix ?? []),
    max,
    filtersKey(request.filters),
    transformKey(request.transform),
    request.cursor === true,
    kind === "full" && request.slides === true,
    request.replica ? [request.replica.by, request.replica.value] : null,
  ]);
}

/**
 * Stable string of a block's `transform`, by value: the frame hands the same parsed object every
 * render, but an edit or a new document can hand an equal one. Order inside `filter` / `sort` / `pick`
 * matters (it is the order they apply in), so no sorting here. No transform gives "".
 */
export function transformKey(transform: Transform | undefined): string {
  return transform === undefined ? "" : JSON.stringify(transform);
}
