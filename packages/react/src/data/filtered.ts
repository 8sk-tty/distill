// Filter state values -> the conditions each dataset is filtered by (ADR 0002 D-1, D-5). The one
// resolution is in the schema package, so `getInitialQueries` gets the same result as the inline
// rows (./filter-match.ts) and the ref resolvers here.
export {
  blockFilters,
  isDatasetFiltered,
  resolveDatasetFilters,
  type FilterSource,
} from "@8sk-tty/distill-schema/internal";
