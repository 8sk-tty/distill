/**
 * The v0.3 fields of `BlockEnvironment` with their neutral values (ltr, comfortable, no palette,
 * no image origins, no hidden series). Tests that build an environment by hand spread this in:
 * `{ width, scrollElement, messages, ...ENV_V03_DEFAULTS }`.
 */
import type { BlockEnvironment } from "../src/internal/contracts.ts";

export const ENV_V03_DEFAULTS = {
  dir: "ltr",
  density: "comfortable",
  domId: undefined,
  palette: undefined,
  imageOrigins: [],
  reviewBadge: false,
  hiddenSeries: [],
  setHiddenSeries: () => {},
} as const satisfies Omit<BlockEnvironment, "width" | "scrollElement" | "messages">;
