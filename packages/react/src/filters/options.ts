/**
 * Choices of select / multi_select filters (ADR 0002 D-5). The renderer's value checks and the
 * filter bar both read the filters from here, so they agree on what can be chosen.
 */
import {
  type ColumnType,
  type Filter,
  isCellValueValid,
  type ParsedDocument,
} from "@8sk-tty/distill-schema";
import { type CheckedFilter, choiceNumber } from "../internal/filter-state.ts";

type Datasets = ParsedDocument["datasets"];
type Binding = Filter["bindings"][number];

/** The dataset a binding points at, if the document has a readable one under that key. */
function boundDataset(datasets: Datasets, { dataset }: Binding) {
  const entry = Object.hasOwn(datasets, dataset) ? datasets[dataset] : undefined;
  return entry?.status === "ok" ? entry.dataset : undefined;
}

interface BoundColumn {
  field: string;
  type: ColumnType;
  /** Empty for a `ref` dataset, whose rows are not in the document. */
  rows: readonly Record<string, unknown>[];
}

function boundColumns(filter: Filter, datasets: Datasets): BoundColumn[] {
  return filter.bindings.flatMap((binding) => {
    const dataset = boundDataset(datasets, binding);
    if (!dataset || dataset.type === "url") return [];
    const column = dataset.columns.find((c) => c.key === binding.field);
    if (!column) return [];
    const rows = dataset.type === "inline" ? dataset.rows : [];
    return [{ field: binding.field, type: column.type, rows }];
  });
}

/** Distinct values of the bound columns, in the order they first appear. */
function valuesOf(columns: BoundColumn[]): string[] {
  const values = new Set<string>();
  for (const { field, type, rows } of columns) {
    if (type !== "string" && type !== "number") continue;
    for (const row of rows) {
      const cell = Object.hasOwn(row, field) ? row[field] : undefined;
      if (cell === null || cell === undefined || !isCellValueValid(type, cell)) continue;
      values.add(String(cell));
    }
  }
  return [...values];
}

function withChoices(filter: Filter, datasets: Datasets): CheckedFilter {
  if (filter.type !== "select" && filter.type !== "multi_select") return filter;
  const columns = boundColumns(filter, datasets);
  // As numbers only when every bound column is one; with a string column, "1" and "1.0" differ.
  const numeric = columns.length > 0 && columns.every((c) => c.type === "number");
  const written = filter.options?.length ? filter.options : valuesOf(columns);
  const distinct = new Map<string | number, string>();
  for (const option of written) {
    const key = numeric ? (choiceNumber(option) ?? option) : option;
    if (!distinct.has(key)) distinct.set(key, option);
  }
  return { ...filter, options: [...distinct.values()], ...(numeric && { numeric }) };
}

const cache = new WeakMap<ParsedDocument, readonly CheckedFilter[]>();

/** The document's filters with `options` filled in. The same document gives the same array. */
export function filtersWithOptions(
  document: ParsedDocument | undefined,
): readonly CheckedFilter[] | undefined {
  if (!document) return undefined;
  let filters = cache.get(document);
  if (!filters) {
    filters = document.filters.map((f) => withChoices(f, document.datasets));
    cache.set(document, filters);
  }
  return filters;
}

/** The filters the bar shows: not those bound only to `url` datasets, which cannot be applied. */
export function barFilters(document: ParsedDocument): readonly CheckedFilter[] {
  const isUrl = (b: Binding) => boundDataset(document.datasets, b)?.type === "url";
  return (filtersWithOptions(document) ?? []).filter(
    (f) => f.bindings.length === 0 || !f.bindings.every(isUrl),
  );
}
