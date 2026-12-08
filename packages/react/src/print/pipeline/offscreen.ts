import type { CSSProperties } from "react";

/** Attribute on the portal container of the button-print copy (a direct child of `document.body`). */
export const PRINT_PORTAL_ATTR = "data-distill-print-portal";

/**
 * Inline placement of the portal container while a button print is in progress. No `display:none`
 * or `visibility:hidden`: the copy must lay out and measure while hidden (charts need a real width).
 * `print.css` overrides this under `@media print` while `html[data-distill-printing]` is set.
 */
export const OFFSCREEN = {
  position: "absolute",
  left: "-10000px",
  top: 0,
  width: "210mm",
  pointerEvents: "none",
} as const satisfies CSSProperties;
