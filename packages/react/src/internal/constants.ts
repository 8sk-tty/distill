/**
 * Table and data constants (assumption A5). The data layer (T1.4), the table (T1.8) and
 * the 100k-row e2e (T2.5) share them.
 */
export const REF_PAGE_SIZE = 100;
/** Most rows one request of a slides table asks for (m5.md 3.5); the rest comes in further pages. */
export const MAX_REQUEST_PAGE_SIZE = 500;
/**
 * The page size of a slides table's `complete` request on screen with this `maxRows`: maxRows up to the cap, so a
 * document cannot make one request unbounded. REF_PAGE_SIZE when maxRows is 0 or not finite.
 */
export function completePageSize(maxRows: number): number {
  return Number.isFinite(maxRows) && maxRows > 0
    ? Math.min(maxRows, MAX_REQUEST_PAGE_SIZE)
    : REF_PAGE_SIZE;
}
/** Pages kept on each side of the visible range; farther pages are evicted. */
export const KEPT_PAGES_AROUND = 2;
/** Fixed row height of the screen table (rows never wrap). */
export const ROW_HEIGHT_PX = 36;
export const OVERSCAN_ROWS = 10;
/** Virtual scrolling starts above this many rows. */
export const VIRTUALIZE_ABOVE_ROWS = 200;
/** Upper bound of rendered body rows: visible rows + this margin (asserted by e2e). */
export const DOM_ROW_MARGIN = 20;
/** Default print.maxRows (design ch.7). */
export const DEFAULT_PRINT_MAX_ROWS = 500;
/** Default readyTimeout in ms (design ch.7). */
export const DEFAULT_READY_TIMEOUT_MS = 10_000;
/** Minimum size of interactive elements (design ch.9). */
export const MIN_TOUCH_TARGET_PX = 44;

// ---------------------------------------------------------------------------
// v0.3 (M3 C2a)
// ---------------------------------------------------------------------------

/** Row height of the compact density: 0.8 × `ROW_HEIGHT_PX`, rounded to a whole px (m3.md 3.3). */
export const ROW_HEIGHT_COMPACT_PX = Math.round(ROW_HEIGHT_PX * 0.8);
/** Screen row height by density. Print ignores density. */
export function rowHeightPx(density: "comfortable" | "compact"): number {
  return density === "compact" ? ROW_HEIGHT_COMPACT_PX : ROW_HEIGHT_PX;
}
/** Most colours a palette may have, and the number of `--ds-series-N` variables. */
export const PALETTE_MAX_COLORS = 12;
/** Longest `nextCursor` a cursor resolver may return (`cursor_invalid` beyond it). */
export const MAX_CURSOR_LENGTH = 4096;
/** Locale languages for which `dir="auto"` is rtl. */
export const RTL_LANGUAGES: readonly string[] = ["ar", "he", "fa", "ur"];
