import { safeParseDocument, type ParsedDocument } from "@8sk-tty/distill-schema";
import type { DistillState, FilterState, ResolvedFilter } from "../src/types.ts";

export const COLUMNS = [
  { key: "name", type: "string" as const },
  { key: "note", type: "string" as const },
  { key: "n", type: "number" as const },
  { key: "day", type: "date" as const },
  { key: "at", type: "datetime" as const },
];

/** A parsed document with an inline dataset `inl`, a ref dataset `orders` and a url dataset `u`. */
export function filterDocument(
  filters: unknown[],
  extra: { timezone?: string; rows?: unknown[] } = {},
): ParsedDocument {
  const result = safeParseDocument(
    {
      version: "1",
      meta: { title: "t", ...(extra.timezone ? { timezone: extra.timezone } : {}) },
      datasets: {
        inl: { type: "inline", columns: COLUMNS, rows: extra.rows ?? [] },
        orders: { type: "ref", sourceKey: "orders", columns: COLUMNS },
        u: { type: "url", url: "https://example.com/rows.json" },
      },
      filters,
      root: {
        id: "root",
        type: "grid",
        children: [
          { id: "t-inl", type: "table", dataset: "inl" },
          { id: "t-ref", type: "table", dataset: "orders" },
        ],
      },
    },
    { rendererVersion: "0.2.0" },
  );
  if (!result.success) throw new Error(JSON.stringify(result));
  return result.document;
}

export const state = (filters?: FilterState): DistillState => ({
  switch: {},
  sort: {},
  ...(filters ? { filters } : {}),
});

/** A `contains` filter on `name`, for store tests that do not need a document. */
export const nameContains = (value: string, id = "q"): ResolvedFilter => ({
  id,
  type: "search",
  conditions: [{ field: "name", op: "contains", value }],
});
