// The one source of the page size of a ref request (m5.md 3.5): the renderer and
// `getInitialQueries` both take it from here, so their first queries are equal.

export const REF_PAGE_SIZE = 100;
/** Most rows one request of a slides table asks for (m5.md 3.5); the rest comes in further pages. */
export const MAX_REQUEST_PAGE_SIZE = 500;
/** Default print.maxRows (design ch.7). */
export const DEFAULT_PRINT_MAX_ROWS = 500;
/** Most rows a table on screen draws at once; a longer one is virtualized. `maxTableCells` counts them. */
export const MAX_PLAIN_TABLE_ROWS = 200;

/**
 * The page size of a slides table's `complete` request on screen with this `maxRows`: maxRows up to
 * the cap, so a document cannot make one request unbounded. REF_PAGE_SIZE when maxRows is 0 or not
 * finite.
 */
export function completePageSize(maxRows: number): number {
  return Number.isFinite(maxRows) && maxRows > 0
    ? Math.min(maxRows, MAX_REQUEST_PAGE_SIZE)
    : REF_PAGE_SIZE;
}

/** Only a slides table that asks for every row at once takes a page of its own size. */
export function tablePageSize(maxRows: number, slidesWhole: boolean): number {
  return slidesWhole ? completePageSize(maxRows) : REF_PAGE_SIZE;
}
