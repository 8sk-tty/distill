// The first queries a page will make, built on a server before anything is drawn (m5.md §3.5).
// Every rule here is the renderer's own: the same functions decide what is drawn and what is asked.
import { blockFilters } from "./block-request.ts";
import { rendersNothing } from "./drawn.ts";
import { joinEffectiveSort, resolveEffectiveSort } from "./effective-sort.ts";
import { filtersWithOptions } from "./filter-choices.ts";
import { checkFilterState, define, isEmpty } from "./filter-state.ts";
import { queryKey } from "./filters-key.ts";
import type { Mode } from "./layout.ts";
import { DEFAULT_PRINT_MAX_ROWS, tablePageSize } from "./page-size.ts";
import { type OkBlockNode, type ParsedDocument, parseForQueries } from "./parse.ts";
import type { FilterState, InitialQuery, InitialQueryState } from "./query.ts";
import {
  cleanOpenSections,
  collectCollapsibles,
  isOpenIn,
  type SectionView,
  settleDrawn,
  walkDrawn,
} from "./section-open.ts";

/** A part of `state` that is not an object is not given: the host may pass anything. */
function objectPart<T>(part: T): T | undefined {
  return typeof part === "object" && part !== null && !Array.isArray(part) ? part : undefined;
}

/**
 * Each filter's value in `state`, else its default, after the checks the renderer makes (D-5). Values
 * that are empty for their filter type are left out, as the renderer leaves them out.
 */
function filterValues(document: ParsedDocument, state: InitialQueryState): FilterState {
  const given: FilterState = {};
  for (const filter of document.filters) {
    // A key that is there without a value takes no default, as in the renderer's filter holder.
    const present = state.filters !== undefined && Object.hasOwn(state.filters, filter.id);
    const value = present ? state.filters?.[filter.id] : filter.defaultValue;
    if (value !== undefined) define(given, filter.id, value);
  }
  const filters = filtersWithOptions(document) ?? [];
  const checked = checkFilterState(filters, given).values;
  const values: FilterState = {};
  for (const filter of filters) {
    const value = Object.hasOwn(checked, filter.id) ? checked[filter.id] : undefined;
    if (value !== undefined && !isEmpty(filter.type, value)) define(values, filter.id, value);
  }
  return values;
}

/** The query of the block's first request, if it asks a resolver for a page. */
function queryOf(
  node: OkBlockNode,
  document: ParsedDocument,
  mode: Mode,
  state: InitialQueryState,
  filters: FilterState,
): InitialQuery | undefined {
  const { block } = node;
  // TODO(M6): a repeat asks for the rows of each replica; until then it asks for none.
  if (block.type === "repeat") return undefined;
  const key = block.dataset;
  if (key === undefined || !Object.hasOwn(document.datasets, key)) return undefined;
  const entry = document.datasets[key];
  if (entry?.status !== "ok") return undefined;
  const { dataset } = entry;
  // A cursor dataset has no page to ask for by number.
  if (dataset.type !== "ref" || dataset.paging === "cursor") return undefined;
  const stateSort =
    state.sort && Object.hasOwn(state.sort, block.id) ? state.sort[block.id] : undefined;
  const { prefix, user } = resolveEffectiveSort(block, dataset.columns, stateSort, "ref");
  const sort = joinEffectiveSort(prefix, user);
  const resolved = blockFilters(block, { document, state: { filters } });
  const table = block.type === "table";
  return {
    datasetKey: key,
    sourceKey: dataset.sourceKey,
    page: 0,
    pageSize: tablePageSize(
      table ? (block.print?.maxRows ?? DEFAULT_PRINT_MAX_ROWS) : Number.POSITIVE_INFINITY,
      table && mode === "slides",
    ),
    ...(sort.length > 0 ? { sort } : {}),
    ...(resolved.length > 0 ? { filters: resolved } : {}),
    purpose: "screen",
  };
}

/**
 * The queries for rows of `ref` datasets that the document's first screen makes in `mode` with
 * `state`, one per distinct query, in document order. Run them on the server and hand the results to
 * the page. A value in `state` wins over the document's default. An id missing from `state.filters`
 * takes the default, so a host that controls `state` passes a cleared filter as an explicit empty
 * value (`""`, `[]` or `{}`).
 *
 * The first screen is assumed wide. Blocks in closed sections are left out (slides open every
 * section), as are cursor datasets and documents that cannot be read. A custom block counts when it
 * has a `ref` dataset: a server has no block registry.
 */
export function getInitialQueries(
  document: unknown,
  { mode, state = {} }: { mode: Mode; state?: InitialQueryState | undefined },
): InitialQuery[] {
  const parsed = parseForQueries(document);
  if (!parsed.success) return [];
  const doc = parsed.document;
  const openSections = objectPart(state.openSections);
  const read: InitialQueryState = {
    switch: objectPart(state.switch),
    sort: objectPart(state.sort),
    filters: objectPart(state.filters),
    openSections:
      openSections && Object.fromEntries(cleanOpenSections(doc.root, openSections).entries),
  };
  const values = filterValues(doc, read);
  const view: SectionView = { mode, tier: "wide", values };
  const closed = new Set<string>();
  if (mode !== "slides") {
    const { byId, groups } = collectCollapsibles(doc.root);
    const drawn = settleDrawn(doc.root, read, view);
    for (const section of byId.values())
      if (drawn.has(section.id) && !isOpenIn(section, groups, read, drawn)) closed.add(section.id);
  }
  const queries = new Map<string, InitialQuery>();
  walkDrawn(doc.root, read, view, closed, rendersNothing, (node) => {
    const query = queryOf(node, doc, mode, read, values);
    if (!query) return;
    const id = queryKey(query);
    if (!queries.has(id)) queries.set(id, query);
  });
  return [...queries.values()];
}
