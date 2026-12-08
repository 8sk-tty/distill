// Value keys for the data layer (T1.4). The frame builds a new request object, `sort` array and
// `setSort` function on every render, so everything is keyed by VALUE, never by identity.
import type { DataRequest } from "../internal/contracts.ts";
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

/** Identity of one block's data subscription. `maxRows` only matters for print (it drives fetching). */
export function consumerKey(request: DataRequest): string {
  const kind = consumerKind(request.purpose);
  const max = kind === "print" ? (Number.isFinite(request.maxRows) ? String(request.maxRows) : "inf") : "";
  return JSON.stringify([kind, request.blockId, request.datasetKey, sortKey(request.sort), max]);
}
