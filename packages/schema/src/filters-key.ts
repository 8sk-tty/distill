import type { InitialQuery, ResolvedFilter } from "./query.ts";

/** One filter's part of `filtersKey`. */
export function filterKey(f: ResolvedFilter): string {
  return JSON.stringify([
    f.id,
    f.type,
    f.conditions.map((c) => [
      c.field,
      c.op,
      c.op === "range"
        ? [c.value.gte ?? null, c.value.lt ?? null]
        : c.op === "in"
          ? c.value.map((v) => JSON.stringify(v)).sort()
          : c.value,
    ]),
  ]);
}

/**
 * Equal filters give an equal string, whatever their order, their object key order and the order of
 * `in` values; no filters give "". `keyOf` is for a caller that keeps the parts.
 */
export function filtersKey(
  filters: readonly ResolvedFilter[],
  keyOf: (filter: ResolvedFilter) => string = filterKey,
): string {
  if (filters.length === 0) return "";
  const byId = [...filters].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return `[${byId.map((f) => keyOf(f)).join(",")}]`;
}

/**
 * Equal queries give an equal string (m5.md §3.5): the order of the filters and of object keys does
 * not matter, the order of the sort does, and no sort equals an empty one.
 */
export function queryKey(
  query: Pick<InitialQuery, "sourceKey" | "page" | "pageSize" | "sort" | "filters">,
): string {
  return JSON.stringify([
    query.sourceKey,
    query.page,
    query.pageSize,
    (query.sort ?? []).map((s) => [s.field, s.dir]),
    filtersKey(query.filters ?? []),
  ]);
}
