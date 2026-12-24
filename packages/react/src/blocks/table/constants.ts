import {
  MIN_TOUCH_TARGET_PX,
  OVERSCAN_ROWS,
  ROW_HEIGHT_PX,
  rowHeightPx,
} from "../../internal/constants.ts";

/** Body rows visible at once in the inner vertical scroller (every tier, except narrow with a host scrollElement; virtual rows). */
export const SCROLLER_MAX_ROWS = 10;
/** Header row height: also the touch target of the sort buttons (design ch.9). */
export const HEADER_HEIGHT_PX = MIN_TOUCH_TARGET_PX;
/** Fixed max height of the inner scroller at a density: the sticky header plus `SCROLLER_MAX_ROWS` rows. */
export function scrollerMaxHeightPx(density: "comfortable" | "compact"): number {
  return HEADER_HEIGHT_PX + SCROLLER_MAX_ROWS * rowHeightPx(density);
}
/** The loading skeleton: the header and 5 rows (m8.md 3.1). */
export function skeletonHeightPx(density: "comfortable" | "compact"): number {
  return HEADER_HEIGHT_PX + 5 * rowHeightPx(density);
}
/**
 * On a slide (always comfortable): the header and 1 row, the least a table is planned at. The plan of
 * the failed or empty table stays while it loads again, so the card must not grow past it.
 */
export const SLIDE_SKELETON_HEIGHT_PX = HEADER_HEIGHT_PX + rowHeightPx("comfortable");
/** The same at the comfortable density (the default, and what print assumes). */
export const SCROLLER_MAX_HEIGHT_PX = HEADER_HEIGHT_PX + SCROLLER_MAX_ROWS * ROW_HEIGHT_PX;
/** Columns never get narrower than this; the table scrolls horizontally inside the block instead. */
export const MIN_COLUMN_WIDTH_PX = 120;
/** Screen only: a date / datetime column keeps room for its formatted value ("2026/06/10 14:30" plus the cell padding). */
export const DATE_COLUMN_WIDTH_PX = 136;
export const DATETIME_COLUMN_WIDTH_PX = 176;
/** First rows a ref table asks for while its status is still "loading" (page 0 holds them). */
export const INITIAL_REQUEST_END = SCROLLER_MAX_ROWS + OVERSCAN_ROWS;
/** Set on the block root: "success" | "empty" | "error" once the table has reported. */
export const SETTLED_ATTR = "data-distill-settled";
/** How long a virtual table waits for a host scroll container that is still `null`, before it scrolls inside its own block. */
export const SCROLL_ELEMENT_GRACE_MS = 1000;
/** Most rows a CSV export takes from a ref dataset (ADR 0002 D-6). Inline datasets have no limit. */
export const CSV_REF_MAX_ROWS = 10_000;
/** A card of the card view: padding above and below its lines, its border, and the gap to the next one. */
export const CARD_PADDING_PX = 8;
export const CARD_BORDER_PX = 1;
export const CARD_GAP_PX = 8;
/**
 * Tallest card list the card view draws. Browsers cap the height of an element (about 17.9M px in
 * Firefox, 33.5M px in Chromium) and the cards past the cap cannot be reached, so a table whose cards
 * would be taller than this shows its rows instead, as it does without `mobile: "cards"`.
 */
export const CARD_LIST_MAX_HEIGHT_PX = 8_000_000;
