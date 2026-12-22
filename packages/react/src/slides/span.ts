import { COLUMNS, CONTENT_WIDTH_PX, GAP_PX } from "./plan/constants.ts";

/** The grid span closest to a width: blocks take some layout decisions from it. */
export const spanFor = (width: number): number =>
  Math.max(
    1,
    Math.min(COLUMNS, Math.round(((width + GAP_PX) / (CONTENT_WIDTH_PX + GAP_PX)) * COLUMNS)),
  );
