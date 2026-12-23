import type { ResolvedFilter } from "./query.ts";

/**
 * Equal filters give an equal string, whatever their object key order and the order of `in`
 * values; no filters give "".
 */
export function filtersKey(filters: readonly ResolvedFilter[]): string {
  if (filters.length === 0) return "";
  return JSON.stringify(
    filters.map((f) => [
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
    ]),
  );
}
