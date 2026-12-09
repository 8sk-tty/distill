/**
 * Print geometry (assumption A4). The print CSS (T2.2), the print tree layout and the chart
 * sizes (T1.7) all read these values, so the page and the charts always agree.
 */
const MM_TO_PX = 96 / 25.4;

export const PAGE = {
  name: "distill-a4",
  widthMm: 210,
  heightMm: 297,
  marginMm: 12,
} as const;

/** Printable content width: 186mm ≈ 703px at 96dpi. */
export const CONTENT_WIDTH_PX = Math.floor((PAGE.widthMm - PAGE.marginMm * 2) * MM_TO_PX);
/** Printable content height: 273mm ≈ 1031px. Charts never exceed one page. */
export const CONTENT_HEIGHT_PX = Math.floor((PAGE.heightMm - PAGE.marginMm * 2) * MM_TO_PX);
/** Gap between two half-width blocks in the report flow. */
export const PAIR_GAP_PX = 16;
export const HALF_WIDTH_PX = Math.floor((CONTENT_WIDTH_PX - PAIR_GAP_PX) / 2);

/** Fixed chart sizes, used only for target="print". */
export const PRINT_CHART = {
  full: { width: CONTENT_WIDTH_PX, height: 300 },
  half: { width: HALF_WIDTH_PX, height: 240 },
} as const;
