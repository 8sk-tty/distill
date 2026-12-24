// Stage dimensions (m4.md §3.1) and the estimates of the computed-height method. Not public.

/** 1280×720 stage, minus side margins (56), top/bottom (40), title area (72) and bottom band (32). */
export const CONTENT_WIDTH_PX = 1168;
export const CONTENT_HEIGHT_PX = 536;
export const TITLE_AREA_PX = 72;
export const GAP_PX = 16;
/** Between the title and the description of a `repeat`, which has no card (blocks/repeat). */
export const REPEAT_TITLE_GAP_PX = 4;
export const COLUMNS = 12;

export const CHART_HEIGHT_PX = 320;
/** Custom and other blocks without `layout.minHeight`, images without a size, fallbacks. */
export const FALLBACK_HEIGHT_PX = 240;

// The values below are not in the spec. They err high and are to be checked against the renderer.

/** Card padding (16 × 2) and border (1 × 2): taken from the height and from the text width. */
export const CARD_CHROME_PX = 34;
/** A block title line and the gap under it; each further line adds `TITLE_LINE_PX`. */
export const BLOCK_TITLE_PX = 34;
export const TITLE_FONT_PX = 16;
export const TITLE_LINE_PX = 22;
/** A description of one line with the gap under it. */
export const BLOCK_DESCRIPTION_PX = 32;
/** `text-sm` lines: descriptions, captions, markdown table cells. */
export const SMALL_FONT_PX = 14;
export const SMALL_LINE_PX = 20;
/** Source and footnote lines under a block (`renderer/block-notes.tsx`). */
export const NOTES_PADDING_PX = 6;
export const NOTES_GAP_PX = 2;
export const NOTES_FONT_PX = 12;
export const NOTES_LINE_PX = 17;
/** The gap above an image caption. */
export const CAPTION_GAP_PX = 6;
/** A one-line heading of a nested section, with the gap under it, and its wrapped lines. */
export const HEADING_PX = 36;
export const HEADING_FONT_PX = 20;
export const HEADING_LINE_PX = 28;
/** `text-xs` KPI labels. */
export const KPI_LABEL_FONT_PX = 12;
export const KPI_LABEL_LINE_PX = 16;

export const BODY_FONT_PX = 16;
export const BODY_LINE_PX = 26;
/** Markdown code lines, the code box padding, and a table row of one line. */
export const CODE_LINE_PX = 23;
export const CODE_PADDING_PX = 24;
export const MD_ROW_PX = 29;
export const CALLOUT_FONT_PX = 14;
export const CALLOUT_LINE_PX = 23;
/** Vertical padding, and the horizontal padding + border + icon column, of a callout. */
export const CALLOUT_PADDING_PX = 24;
export const CALLOUT_INSET_PX = 64;

/** The least height of a KPI card; a fuller item makes every card of its grid taller. */
export const KPI_CARD_PX = 128;
/** Border, padding, label and value; then each optional part of a card with the gap above it. */
export const KPI_CARD_BASE_PX = 63;
export const KPI_COMPARISON_PX = 18;
export const KPI_TARGET_PX = 20;
export const KPI_BAR_PX = 10;
export const KPI_SPARKLINE_PX = 30;
/** `minmax(9rem, 1fr)` and the gap of the KPI grid. */
export const KPI_MIN_WIDTH_PX = 144;
export const KPI_GAP_PX = 8;

export const TABLE_OMITTED_PX = 29;
/** The CSV export bar over a table: a 44px button and its bottom padding. */
export const TABLE_TOOLBAR_PX = 52;
/** `ds:py-6` above and under the empty text of a table (blocks/table `Message`, 14px on 20px lines). */
export const TABLE_MESSAGE_PADDING_PX = 48;

export const COVER_TITLE_PX = 56;
export const COVER_LINE_PX = 32;
/** Assumed font sizes of the cover title and meta lines, to estimate how they wrap. */
export const COVER_TITLE_FONT_PX = 48;
export const COVER_FONT_PX = 20;

/** The control slot of a switch drawn on a slide, and the gap under it (the switch's own). */
export const SWITCH_SLOT_PX = 45;
export const SWITCH_GAP_PX = 12;
export const SWITCH_CONTROL_PX = SWITCH_SLOT_PX + SWITCH_GAP_PX;
