/**
 * Choices of select / multi_select filters (ADR 0002 D-5). The value checks and the filter bar both
 * read the filters from here, so they agree on what can be chosen.
 */
import { type ColumnType, distinctValues } from "./dataset.ts";
import type { Filter } from "./filter.ts";
import { type CheckedFilter, choiceNumber } from "./filter-state.ts";
import type { ParsedDocument } from "./parse.ts";

type Datasets = ParsedDocument["datasets"];
type Binding = Filter["bindings"][number];

/** The dataset a binding points at, if the document has a readable one under that key. */
export function boundDataset(datasets: Datasets, { dataset }: Binding) {
  const entry = Object.hasOwn(datasets, dataset) ? datasets[dataset] : undefined;
  return entry?.status === "ok" ? entry.dataset : undefined;
}

interface BoundColumn {
  field: string;
  type: ColumnType;
  /** Empty for a `ref` or `url` dataset, whose rows are not in the document. */
  rows: readonly Record<string, unknown>[];
}

function boundColumns(filter: Filter, datasets: Datasets): BoundColumn[] {
  // A column bound again has nothing to add.
  const read = new Set<string>();
  return filter.bindings.flatMap((binding) => {
    const id = JSON.stringify([binding.dataset, binding.field]);
    if (read.has(id)) return [];
    read.add(id);
    const dataset = boundDataset(datasets, binding);
    if (!dataset) return [];
    const column = dataset.columns.find((c) => c.key === binding.field);
    if (!column) return [];
    const rows = dataset.type === "inline" ? dataset.rows : [];
    return [{ field: binding.field, type: column.type, rows }];
  });
}

/** Distinct values of the bound columns, in the order they first appear. */
function valuesOf(columns: BoundColumn[], stopAt = Infinity): string[] {
  const values = new Set<string>();
  for (const { field, type, rows } of columns) {
    if (type !== "string" && type !== "number") continue;
    for (const cell of distinctValues(rows, field, type)) {
      values.add(String(cell));
      if (values.size >= stopAt) return [...values];
    }
  }
  return [...values];
}

/**
 * Whether a select offers more than `most` choices, written or read from the data. Collects no
 * further than the first one too many; a column is read whole, once (`distinctValues`).
 */
export function hasMoreChoicesThan(filter: Filter, datasets: Datasets, most: number): boolean {
  if (filter.type !== "select" && filter.type !== "multi_select") return false;
  if (filter.options?.length) return filter.options.length > most;
  return valuesOf(boundColumns(filter, datasets), most + 1).length > most;
}

/** `filter` with its choices filled in: the written ones, or the values of the bound columns. */
export function withChoices(filter: Filter, datasets: Datasets): CheckedFilter {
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
