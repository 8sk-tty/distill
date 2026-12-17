// Columns of the ref datasets of a document, grouped by `sourceKey` (one resolver serves one key).
import type { Column } from "@8sk-tty/distill";

interface RefDataset {
  type?: unknown;
  sourceKey?: unknown;
  columns?: unknown;
  paging?: unknown;
}

/**
 * Datasets that share a `sourceKey` share one resolver, so its rows need the UNION of their columns
 * (by column key, first definition wins). Tolerates any shape: the document may be invalid.
 * `paging: "cursor"` datasets are served by a cursor resolver, so they are listed only with `cursor: true`.
 */
export function refColumnsBySourceKey(
  doc: unknown,
  { cursor = false }: { cursor?: boolean } = {},
): Map<string, Column[]> {
  const out = new Map<string, Column[]>();
  const datasets = (doc as { datasets?: unknown } | null)?.datasets;
  if (typeof datasets !== "object" || datasets === null) return out;
  for (const ds of Object.values(datasets as Record<string, RefDataset | null>)) {
    if (ds?.type !== "ref" || typeof ds.sourceKey !== "string" || !Array.isArray(ds.columns))
      continue;
    if ((ds.paging === "cursor") !== cursor) continue;
    const columns = out.get(ds.sourceKey) ?? [];
    for (const c of ds.columns) {
      if (typeof c !== "object" || c === null || typeof (c as { key?: unknown }).key !== "string")
        continue;
      if (!columns.some((existing) => existing.key === (c as Column).key))
        columns.push(c as Column);
    }
    out.set(ds.sourceKey, columns);
  }
  return out;
}
