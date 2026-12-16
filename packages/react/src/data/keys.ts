// Value keys for the data layer (T1.4). The frame builds a new request object, `sort` array and
// `setSort` function on every render, so everything is keyed by VALUE, never by identity.
import { DEFAULT_PRINT_MAX_ROWS } from "../internal/constants.ts";
import { filtersKey, type DataRequest } from "../internal/contracts.ts";
import type { SortSpec } from "../types.ts";

export type ConsumerKind = "paged" | "print";

/** Stable string of an effective sort (order matters; field names cannot collide). */
export function sortKey(sort: readonly SortSpec[]): string {
  return sort.length === 0 ? "" : JSON.stringify(sort.map((s) => [s.field, s.dir]));
}

/**
 * "screen" and "snapshot" share one consumer (a snapshot is a read-only view over the screen
 * consumer, cross-part decision 8); "print" is its own consumer.
 */
export function consumerKind(purpose: DataRequest["purpose"]): ConsumerKind {
  return purpose === "print" ? "print" : "paged";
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
 * changes the row order) and the filters. `maxRows` only matters for print (it drives fetching).
 */
export function consumerKey(request: DataRequest): string {
  const kind = consumerKind(request.purpose);
  const normalized = normalizeMaxRows(request.maxRows);
  const max = kind === "print" ? (Number.isFinite(normalized) ? String(normalized) : "inf") : "";
  return JSON.stringify([
    kind,
    request.blockId,
    request.datasetKey,
    sortKey(request.sort),
    sortKey(request.sortPrefix ?? []),
    max,
    filtersKey(request.filters),
  ]);
}
