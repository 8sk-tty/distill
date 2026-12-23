/**
 * The filters the filter bar draws. The choices of select / multi_select filters (ADR 0002 D-5) are
 * filled in by `filtersWithOptions`, shared with `getInitialQueries` through the schema package.
 */
import type { ParsedDocument } from "@8sk-tty/distill-schema";
import { filtersWithOptions, type CheckedFilter } from "@8sk-tty/distill-schema/internal";

export { filtersWithOptions } from "@8sk-tty/distill-schema/internal";

/** The filters the bar (and the print summary) shows. */
export function barFilters(document: ParsedDocument): readonly CheckedFilter[] {
  return filtersWithOptions(document) ?? [];
}
