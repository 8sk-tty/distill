/**
 * The filters the filter bar draws. The choices of select / multi_select filters (ADR 0002 D-5) are
 * filled in by `filtersWithOptions`, shared with `getInitialQueries` through the schema package.
 */
import type { Filter, ParsedDocument } from "@8sk-tty/distill-schema";
import {
  boundDataset,
  filtersWithOptions,
  type CheckedFilter,
} from "@8sk-tty/distill-schema/internal";

export { filtersWithOptions } from "@8sk-tty/distill-schema/internal";

type Binding = Filter["bindings"][number];

/** The filters the bar shows: not those bound only to `url` datasets, which cannot be applied. */
export function barFilters(document: ParsedDocument): readonly CheckedFilter[] {
  const isUrl = (b: Binding) => boundDataset(document.datasets, b)?.type === "url";
  return (filtersWithOptions(document) ?? []).filter(
    (f) => f.bindings.length === 0 || !f.bindings.every(isUrl),
  );
}
