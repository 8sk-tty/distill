// Filter state values -> the conditions each dataset is filtered by (ADR 0002 D-1, D-5). The one
// resolution is in the schema package, so `getInitialQueries` gets the same result as the inline
// rows (./filter-match.ts) and the ref resolvers here.
// The schema package takes columns from inline and ref datasets only, so a `url` dataset is shown to
// it as an inline one without rows (m5.md 3.6: its rows are filtered like inline rows).
import type { Block, ParsedDocument } from "@8sk-tty/distill-schema";
import {
  blockFilters as schemaBlockFilters,
  isDatasetFiltered as schemaIsDatasetFiltered,
  resolveDatasetFilters as schemaResolveDatasetFilters,
  type FilterSource,
} from "@8sk-tty/distill-schema/internal";
import type { ResolvedFilter } from "../types.ts";

export type { FilterSource };

const views = new WeakMap<ParsedDocument, ParsedDocument>();

function viewOf(document: ParsedDocument): ParsedDocument {
  let view = views.get(document);
  if (view) return view;
  let changed = false;
  const datasets = Object.fromEntries(
    Object.entries(document.datasets).map(([key, entry]) => {
      if (entry.status !== "ok" || entry.dataset.type !== "url") return [key, entry];
      changed = true;
      const { columns } = entry.dataset;
      return [key, { ...entry, dataset: { type: "inline" as const, columns, rows: [] } }];
    }),
  );
  view = changed ? { ...document, datasets } : document;
  views.set(document, view);
  return view;
}

const viewSource = ({ document, state }: FilterSource): FilterSource => ({
  document: viewOf(document),
  state,
});

export function resolveDatasetFilters(datasetId: string, source: FilterSource): ResolvedFilter[] {
  return schemaResolveDatasetFilters(datasetId, viewSource(source));
}

export function isDatasetFiltered(datasetId: string, source: FilterSource): boolean {
  return schemaIsDatasetFiltered(datasetId, viewSource(source));
}

export function blockFilters(block: Block, source: FilterSource): ResolvedFilter[] {
  return schemaBlockFilters(block, viewSource(source));
}
