/**
 * Which filters apply to a dataset (ADR 0002 D-5). Stubs until the data layer resolves the
 * filter bindings: they answer as if no filter had a value.
 */
import type { ParsedDocument } from "@8sk-tty/distill-schema";
import type { DistillState, ResolvedFilter } from "../types.ts";

export interface FilterSource {
  document: ParsedDocument;
  state: DistillState;
}

/** The filters with a value that are bound to the dataset. */
export function resolveDatasetFilters(_datasetId: string, _source: FilterSource): ResolvedFilter[] {
  return [];
}

/** True while a filter changes the rows of the dataset (a total row is hidden then). */
export function isDatasetFiltered(_datasetId: string, _source: FilterSource): boolean {
  return false;
}
