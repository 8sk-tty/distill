// Stage dimensions (m4.md §3.1) and the estimates of the computed-height method. Not public.

/** 1280×720 stage, minus side margins (56), top/bottom (40), title area (72) and bottom band (32). */
export const CONTENT_WIDTH_PX = 1168;
export const CONTENT_HEIGHT_PX = 536;
export const TITLE_AREA_PX = 72;
export const GAP_PX = 16;
export const COLUMNS = 12;

export const CHART_HEIGHT_PX = 320;
/** Custom and other blocks without `layout.minHeight`, images without a size, fallbacks. */
export const FALLBACK_HEIGHT_PX = 240;

// The values below are not in the spec. They err high and are to be checked against the renderer.

/** Card padding (16 × 2) and border (1 × 2): taken from the height and from the text width. */
export const CARD_CHROME_PX = 34;
/** A block title line and the gap under it. */
export const BLOCK_TITLE_PX = 34;
export const BLOCK_DESCRIPTION_PX = 32;
/** The heading of a nested section, with the gap under it. */
export const HEADING_PX = 36;

export const BODY_FONT_PX = 16;
export const BODY_LINE_PX = 26;
export const CALLOUT_FONT_PX = 14;
export const CALLOUT_LINE_PX = 23;
/** Vertical padding, and the horizontal padding + border + icon column, of a callout. */
export const CALLOUT_PADDING_PX = 24;
export const CALLOUT_INSET_PX = 64;

export const KPI_CARD_PX = 128;
/** `minmax(9rem, 1fr)` and the gap of the KPI grid. */
export const KPI_MIN_WIDTH_PX = 144;
export const KPI_GAP_PX = 8;

export const TABLE_OMITTED_PX = 29;

export const COVER_TITLE_PX = 56;
export const COVER_LINE_PX = 32;
