// Building blocks that the react package shares with this one (assumption A-3). Not part of the
// public API: this entry is for the Distill packages and may change in any release.
//
// The same comparison runs when a document is read (what `transform` and `conditionalFormats` may
// say) and when it is drawn, so the two cannot disagree. The same goes for everything that decides
// what is asked of a resolver: `getInitialQueries` (public) and the renderer share it.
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
export { blockFilters } from "./block-request.ts";
export { checkClaimsWith, matchOf, type RowIndex } from "./claims.ts";
export { nextDay, startOfDay } from "./day-bounds.ts";
export { FEATURES, newestFeatures, type FeatureUse, type FeatureVersion } from "./features.ts";
export {
  DEFAULT_REPEAT_MAX,
  expandRepeat,
  replicaBlock,
  groupReplicaRows,
  replicaRows,
  replicaState,
  type RepeatExpansion,
  type RepeatReplica,
  type RepeatValue,
  type ReplicaAddress,
} from "./repeat.ts";
export {
  candidateLabel,
  candidatesOf,
  defaultPrintAs,
  effectivePrintAs,
  hasText,
  holdsPageBreak,
  isPageBreak,
  isStaticOutput,
  offeredCandidates,
  printAsOf,
  rendersNothing,
  selectedCandidate,
  shownCandidates,
  visibleNodes,
  type Candidate,
  type Control,
  type PrintAs,
  type Tier,
} from "./drawn.ts";
export { joinEffectiveSort, resolveEffectiveSort } from "./effective-sort.ts";
export { boundDataset, filtersWithOptions } from "./filter-choices.ts";
export { isDatasetFiltered, resolveDatasetFilters, type FilterSource } from "./filter-resolve.ts";
export {
  check,
  checkFilterState,
  choiceNumber,
  comparable,
  define,
  emptyValue,
  entries,
  isEmpty,
  plain,
  SEARCH_MAX_CODE_POINTS,
  UNSAFE_TEXT,
  type CheckedFilter,
  type FilterStateDiagnostic,
} from "./filter-state.ts";
export { filterKey, filtersKey, queryKey } from "./filters-key.ts";
export {
  completePageSize,
  DEFAULT_PRINT_MAX_ROWS,
  MAX_REQUEST_PAGE_SIZE,
  REF_PAGE_SIZE,
  tablePageSize,
} from "./page-size.ts";
export {
  cutRows,
  invalidLimits,
  isLongerThan,
  repeatMax,
  resolveLimits,
  type RowCut,
  type Truncation,
} from "./limits.ts";
export { MARKDOWN_MAX_CODE_POINTS, markdownCells, MAX_CELLS_PER_TEXT } from "./markdown-cells.ts";
export { MAX_COUNTED, parseForQueries, type ParsedDocument } from "./parse.ts";
export type { RepeatBlock } from "./blocks/schemas.ts";
export { holdsAllRows, type Dataset } from "./dataset.ts";
export {
  collapsibleBlock,
  collectCollapsibles,
  entryOf,
  isOpenIn,
  cleanOpenSections,
  settleDrawn,
  walkDrawn,
  type Collapsible,
  type Collected,
  type DroppedOpenEntry,
  type OpenState,
  type SectionView,
} from "./section-open.ts";
export { chartPoints, documentSize, type DocumentSize, RECOMMENDED } from "./document-size.ts";
export { stableStringify } from "./stable-stringify.ts";
export { evaluateWhen } from "./when.ts";
export { DEFAULT_TIME_ZONE, validTimeZone } from "./time-zone.ts";
export { checkTransform, type CheckedTransform, type TransformProblem } from "./transform.ts";
