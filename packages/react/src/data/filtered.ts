// Filter state values -> the conditions each dataset is filtered by (ADR 0002 D-1, D-5). The one
// resolution is in the schema package, so `getInitialQueries` gets the same result as the inline
// rows (./filter-match.ts) and the ref resolvers here. This file only keeps the results: blocks on
// one dataset share one list for as long as the document and the values are the same objects. The
// lists are shared, so nothing may change one.
import type { Block, ParsedDocument } from "@8sk-tty/distill-schema";
import {
  blockFilters as filtersOfBlock,
  isDatasetFiltered as isFiltered,
  resolveDatasetFilters as resolve,
  type FilterSource,
  type RepeatReplica,
  type ReplicaAddress,
} from "@8sk-tty/distill-schema/internal";
import type { ResolvedFilter } from "../types.ts";

export type { FilterSource };

type Lists = Map<string, ResolvedFilter[]>;
const kept = new WeakMap<ParsedDocument, WeakMap<object, Lists>>();

/** The lists kept for the document and the filter values; undefined when the values are no object. */
function listsOf({ document, state }: FilterSource): Lists | undefined {
  let values: unknown;
  try {
    values = state.filters;
  } catch {
    return undefined; // a getter or proxy of the host that throws
  }
  if (typeof values !== "object" || values === null) return undefined;
  let byValues = kept.get(document);
  if (!byValues) kept.set(document, (byValues = new WeakMap()));
  let lists = byValues.get(values);
  if (!lists) byValues.set(values, (lists = new Map()));
  return lists;
}

/** `resolveDatasetFilters` of the schema package, once per dataset and filter left out. */
export function resolveDatasetFilters(
  datasetId: string,
  source: FilterSource,
  exclude?: string,
): ResolvedFilter[] {
  const lists = listsOf(source);
  if (!lists) return resolve(datasetId, source, exclude);
  const key = JSON.stringify([datasetId, exclude]);
  let list = lists.get(key);
  if (!list) lists.set(key, (list = resolve(datasetId, source, exclude)));
  return list;
}

/** `blockFilters` of the schema package, on the kept lists. */
export function blockFilters(
  block: Block,
  source: FilterSource,
  replica?: RepeatReplica,
): ResolvedFilter[] {
  return filtersOfBlock(block, source, replica, resolveDatasetFilters);
}

/** `isDatasetFiltered` of the schema package, on the kept lists. */
export function isDatasetFiltered(
  datasetId: string,
  source: FilterSource,
  replica?: ReplicaAddress,
): boolean {
  return isFiltered(datasetId, source, replica, resolveDatasetFilters);
}
