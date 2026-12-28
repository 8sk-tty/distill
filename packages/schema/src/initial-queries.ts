// The first queries a page will make, built on a server before anything is drawn (m5.md §3.5).
// Every rule here is the renderer's own: the same functions decide what is drawn and what is asked.
import type { DistillLimits } from "./limits.ts";
import { filterScope } from "./block-request.ts";
import type { Block } from "./blocks/schemas.ts";
import { holdsAllRows } from "./dataset.ts";
import { rendersNothing } from "./drawn.ts";
import { joinEffectiveSort, resolveEffectiveSort } from "./effective-sort.ts";
import { filtersWithOptions } from "./filter-choices.ts";
import { type FilterSource, resolveDatasetFilters } from "./filter-resolve.ts";
import { checkFilterState, define, isEmpty } from "./filter-state.ts";
import { queryKey } from "./filters-key.ts";
import type { Mode } from "./layout.ts";
import { DEFAULT_PRINT_MAX_ROWS, tablePageSize } from "./page-size.ts";
import { type OkBlockNode, type ParsedDocument, parseForQueries } from "./parse.ts";
import type { FilterState, InitialQuery, InitialQueryState, ResolvedFilter } from "./query.ts";
import { expandRepeat, type RepeatReplica, replicaBlock, replicaState } from "./repeat.ts";
import {
  cleanOpenSections,
  collectCollapsibles,
  isOpenIn,
  type SectionView,
  settleDrawn,
  walkDrawn,
} from "./section-open.ts";
import type { SortSpec } from "./sort.ts";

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

/** Resolves each scope's filters once, and numbers the results so that equal ones are seen cheaply. */
function sharedFilters(source: FilterSource) {
  const scopes = new Map<string, { id: number; filters: ResolvedFilter[] }>();
  return (block: Block) => {
    const scope = filterScope(block);
    const key = JSON.stringify(scope ? [scope.dataset, scope.exclude ?? null] : null);
    let found = scopes.get(key);
    if (!found) {
      const filters = scope ? resolveDatasetFilters(scope.dataset, source, scope.exclude) : [];
      found = { id: scopes.size, filters };
      scopes.set(key, found);
    }
    return found;
  };
}

/**
 * The queries of the block's first requests, if it asks a resolver for pages: one, or one per
 * replica of a repeat.
 */
function queriesOf(
  node: OkBlockNode,
  document: ParsedDocument,
  mode: Mode,
  state: InitialQueryState,
  filtersOf: ReturnType<typeof sharedFilters>,
  seen: Set<string>,
): InitialQuery[] {
  const { block } = node;
  const key = block.dataset;
  if (key === undefined || !Object.hasOwn(document.datasets, key)) return [];
  const entry = document.datasets[key];
  if (entry?.status !== "ok") return [];
  const { dataset } = entry;
  // Only a page-numbered ref has pages to ask for: a cursor one has no page numbers, and the others are
  // read whole.
  if (dataset.type !== "ref" || holdsAllRows(dataset) || dataset.paging === "cursor") return [];
  const query = (
    drawn: Block,
    stateSort: SortSpec[] | undefined,
    replica?: RepeatReplica,
  ): InitialQuery[] => {
    const { prefix, user } = resolveEffectiveSort(drawn, dataset.columns, stateSort, "ref");
    const sort = joinEffectiveSort(prefix, user);
    const shared = filtersOf(drawn);
    // The replica's filter comes last, as in `blockFilters`. It applies only where filters do.
    const own = filterScope(drawn) ? replica?.filter : undefined;
    const table = drawn.type === "table";
    const asked = {
      datasetKey: key,
      sourceKey: dataset.sourceKey,
      page: 0,
      pageSize: tablePageSize(
        table ? (drawn.print?.maxRows ?? DEFAULT_PRINT_MAX_ROWS) : Number.POSITIVE_INFINITY,
        table && mode === "slides",
      ),
      ...(sort.length > 0 ? { sort } : {}),
    };
    // A block that asks what an earlier one did is left out before its filters are written out.
    const same = JSON.stringify([asked, shared.id, own ?? null]);
    if (seen.has(same)) return [];
    seen.add(same);
    const filters = own ? [...shared.filters, own] : [...shared.filters];
    return [{ ...asked, ...(filters.length > 0 ? { filters } : {}), purpose: "screen" }];
  };
  if (block.type !== "repeat") {
    const stateSort =
      state.sort && Object.hasOwn(state.sort, block.id) ? state.sort[block.id] : undefined;
    return query(block, stateSort);
  }
  const expansion = expandRepeat(block, dataset);
  if (expansion === "pending") return [];
  const drawn = replicaBlock(block);
  return expansion.replicas.flatMap((replica) =>
    query(drawn, replicaState(state.repeat, replica)?.sort, replica),
  );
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
 * has a `ref` dataset: a server has no block registry. `limits` are the ones the renderer is given:
 * with others the two can differ on which filters and blocks there are.
 */
export function getInitialQueries(
  document: unknown,
  {
    mode,
    state = {},
    limits,
  }: {
    mode: Mode;
    state?: InitialQueryState | undefined;
    limits?: Partial<DistillLimits> | undefined;
  },
): InitialQuery[] {
  const parsed = parseForQueries(document, limits);
  if (!parsed.success) return [];
  const doc = parsed.document;
  const openSections = objectPart(state.openSections);
  const read: InitialQueryState = {
    switch: objectPart(state.switch),
    sort: objectPart(state.sort),
    filters: objectPart(state.filters),
    openSections:
      openSections && Object.fromEntries(cleanOpenSections(doc.root, openSections).entries),
    repeat: objectPart(state.repeat),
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
  const filtersOf = sharedFilters({ document: doc, state: { filters: values } });
  const seen = new Set<string>();
  walkDrawn(doc.root, read, view, closed, rendersNothing, (node) => {
    for (const query of queriesOf(node, doc, mode, read, filtersOf, seen)) {
      const id = queryKey(query);
      if (!queries.has(id)) queries.set(id, query);
    }
  });
  return [...queries.values()];
}
