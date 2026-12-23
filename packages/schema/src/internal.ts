// Building blocks that the react package shares with this one (assumption A-3). Not part of the
// public API: this entry is for the Distill packages and may change in any release.
//
// The same comparison runs when a document is read (what `transform` and `conditionalFormats` may
// say) and when it is drawn, so the two cannot disagree. The same goes for the key of a filter list
// and the time zone rule, which a server also needs to build the first query.
export {
  collatorFor,
  DEFAULT_SORT_LOCALE,
  IN_MAX,
  makeMatcher,
  matchOp,
  opValueProblem,
  sortRows,
  type CompareOp,
  type SortOptions,
  type SortResult,
} from "./compare.ts";
export { filtersKey } from "./filters-key.ts";
export { DEFAULT_TIME_ZONE, validTimeZone } from "./time-zone.ts";
export { checkTransform, type CheckedTransform, type TransformProblem } from "./transform.ts";
