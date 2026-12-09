/**
 * Table and data constants (assumption A5). The data layer (T1.4), the table (T1.8) and
 * the 100k-row e2e (T2.5) share them.
 */
export const REF_PAGE_SIZE = 100;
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
