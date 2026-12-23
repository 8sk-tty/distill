// The first queries a page will make, built on a server before anything is drawn (m5.md §3.5).
// Every rule here is the renderer's own: the same functions decide what is drawn and what is asked.
import { blockFilters } from "./block-request.ts";
import { rendersNothing } from "./drawn.ts";
import { joinEffectiveSort, resolveEffectiveSort } from "./effective-sort.ts";
import { filtersWithOptions } from "./filter-choices.ts";
import { checkFilterState, define } from "./filter-state.ts";
import { queryKey } from "./filters-key.ts";
import type { Mode } from "./layout.ts";
import { DEFAULT_PRINT_MAX_ROWS, tablePageSize } from "./page-size.ts";
import { type OkBlockNode, type ParsedDocument, parseForQueries } from "./parse.ts";
import type { FilterState, InitialQuery, InitialQueryState } from "./query.ts";
import {
  collectCollapsibles,
  isOpenIn,
  type SectionView,
  settleDrawn,
  walkDrawn,
} from "./section-open.ts";

/** Each filter's value in `state`, else its default, after the checks the renderer makes (D-5). */
function filterValues(document: ParsedDocument, state: InitialQueryState): FilterState {
  const given: FilterState = {};
  for (const filter of document.filters) {
    const own =
      state.filters && Object.hasOwn(state.filters, filter.id)
        ? state.filters[filter.id]
        : undefined;
    const value = own === undefined ? filter.defaultValue : own;
    if (value !== undefined) define(given, filter.id, value);
  }
  return checkFilterState(filtersWithOptions(document) ?? [], given).values;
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
 * the page. A value in `state` wins over the document's default.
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
  const values = filterValues(doc, state);
  const view: SectionView = { mode, tier: "wide", values };
  const closed = new Set<string>();
  if (mode !== "slides") {
    const { byId, groups } = collectCollapsibles(doc.root);
    const drawn = settleDrawn(doc.root, state, view);
    for (const section of byId.values())
      if (drawn.has(section.id) && !isOpenIn(section, groups, state, drawn)) closed.add(section.id);
  }
  const queries = new Map<string, InitialQuery>();
  walkDrawn(doc.root, state, view, closed, rendersNothing, (node) => {
    const query = queryOf(node, doc, mode, state, values);
    if (!query) return;
    const id = queryKey(query);
    if (!queries.has(id)) queries.set(id, query);
  });
  return [...queries.values()];
}
