import type { Filter, FilterValue } from "./filter.ts";
import type { SortSpec } from "./sort.ts";

// Types of a query for rows and of the state it is made from (m3.md §3.19, m5.md §3.5). They live
// here so that a server can build the first query without importing the React package.

/**
 * One condition on a column (v0.2). `value` is a string for a string column and a number for a
 * number column. `range` includes `gte` and excludes `lt`, as `YYYY-MM-DD` for a date column and
 * as ISO 8601 with an offset for a datetime column.
 *
 * Map `field` to a real column with an allow list per `sourceKey`, pass values as parameters, and
 * escape `%` and `_` if you implement `contains` with LIKE. Filters are not an authorization
 * boundary: the resolver decides what the caller may see. Reject an `op` you do not know.
 */
export type ResolvedCondition =
  | { field: string; op: "eq"; value: string | number }
  | { field: string; op: "in"; value: (string | number)[] }
  | { field: string; op: "range"; value: { gte?: string; lt?: string } }
  | { field: string; op: "contains"; value: string };

/** A filter that has a value, bound to the requested dataset (v0.2). */
export interface ResolvedFilter {
  id: string;
  type: Filter["type"];
  /** A row passes the filter if it matches any of these. It must pass every filter. */
  conditions: ResolvedCondition[];
}

/**
 * filter id → value (v0.2). An empty value (`""`, `[]`, `{}`) does not filter; the renderer
 * reports it for a filter that was cleared and would otherwise get its default back.
 */
export type FilterState = Record<string, FilterValue>;

/** The first query of a ref table, without the parts only a running page has (`signal`). */
export type InitialQuery = {
  datasetKey: string;
  sourceKey: string;
  page: number;
  pageSize: number;
  sort?: SortSpec[];
  filters?: ResolvedFilter[];
  purpose: "screen";
};

/** The view state the first queries are built from. */
export type InitialQueryState = {
  switch?: Record<string, string>;
  sort?: Record<string, SortSpec[]>;
  /**
   * An id missing here takes the document's default. A host that controls the Renderer's `state`
   * passes a cleared filter as an explicit empty value (`""`, `[]` or `{}`).
   */
  filters?: FilterState;
  openSections?: Record<string, boolean>;
  /** Per replica of a repeat: repeat id → `n` (from 1, as a decimal string) → its state. */
  repeat?: Record<string, Record<string, { sort?: SortSpec[] }>>;
};
