// What one block asks of its dataset (m5.md §3.1, §3.5). The renderer's data request and
// `getInitialQueries` both take the filters from here, so their first queries are equal.
import type { Block } from "./blocks/schemas.ts";
import { type FilterSource, resolveDatasetFilters } from "./filter-resolve.ts";
import type { ResolvedFilter } from "./query.ts";
import type { RepeatReplica } from "./repeat.ts";

/** The block types that receive filtered rows (ADR 0002 D-5). KPI and insight are never filtered. */
const FILTERED_TYPES: ReadonlySet<string> = new Set(["chart", "table", "custom"]);

/**
 * The dataset whose filters reach the block, and the one filter left out. Blocks with an equal
 * scope have equal filters, a replica's own aside.
 */
export function filterScope(block: Block): { dataset: string; exclude?: string } | undefined {
  if (block.dataset === undefined || !FILTERED_TYPES.has(block.type)) return undefined;
  const own = block.type === "chart" ? block.props?.crossFilter?.filter : undefined;
  return { dataset: block.dataset, ...(own !== undefined && { exclude: own }) };
}

/**
 * The filters the block's rows are filtered by. A chart is not filtered by its own `crossFilter`.
 * A `repeat` has no rows of its own: ask with `replicaBlock(repeat)` (repeat.ts), so a
 * cross-filter's source is the whole repeat, and give the `replica`, whose filter comes last.
 * `resolve` is for a caller that keeps the resolved lists.
 */
export function blockFilters(
  block: Block,
  source: FilterSource,
  replica?: RepeatReplica,
  resolve: typeof resolveDatasetFilters = resolveDatasetFilters,
): ResolvedFilter[] {
  const scope = filterScope(block);
  if (!scope) return [];
  const filters = resolve(scope.dataset, source, scope.exclude);
  return replica?.filter ? [...filters, replica.filter] : filters;
}
