/**
 * `filtersKey` of the schema package, with the part of each filter worked out once per object. Blocks
 * on one dataset share the objects (data/filtered.ts), and nothing changes a resolved filter.
 */
import { filterKey, filtersKey as keyOfAll } from "@8sk-tty/distill-schema/internal";
import type { ResolvedFilter } from "../types.ts";

const keys = new WeakMap<ResolvedFilter, string>();

function keptKey(filter: ResolvedFilter): string {
  let key = keys.get(filter);
  if (key === undefined) {
    key = filterKey(filter);
    keys.set(filter, key);
  }
  return key;
}

export function filtersKey(filters: readonly ResolvedFilter[]): string {
  return keyOfAll(filters, keptKey);
}
