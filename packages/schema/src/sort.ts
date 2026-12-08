export interface SortSpec {
  field: string;
  dir: "asc" | "desc";
}

/**
 * The single rule for table sorting (ADR 0002): applied to `defaultSort` at load time and to
 * `state.sort[tableId]` before rendering or calling a resolver. Drops fields that are not
 * displayed and repeated fields, keeping the first occurrence.
 */
export function sanitizeTableSort(
  displayedKeys: readonly string[],
  sort: readonly SortSpec[],
): { sort: SortSpec[]; removed: string[] } {
  const allowed = new Set(displayedKeys);
  const seen = new Set<string>();
  const kept: SortSpec[] = [];
  const removed: string[] = [];
  for (const s of sort) {
    if (!allowed.has(s.field) || seen.has(s.field)) {
      removed.push(s.field);
      continue;
    }
    seen.add(s.field);
    kept.push(s);
  }
  return { sort: kept, removed };
}
