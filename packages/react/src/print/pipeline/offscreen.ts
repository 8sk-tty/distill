import type { CSSProperties } from "react";

/** Attribute on the portal container of the button-print copy (a direct child of `document.body`). */
export const PRINT_PORTAL_ATTR = "data-distill-print-portal";

/**
 * Inline placement of the portal container while a button print is in progress: a zero-size, clipped box
 * at the page origin, so that however long the copy is it adds nothing to the host page's scroll size
 * (a copy placed at a negative `left` still lengthened the page, and widened it in RTL). No `display:none`
 * or `visibility:hidden`: the copy lays out for real inside it (`OFFSCREEN_PAGE`) and charts can measure it.
 * `styles/print/base.css` overrides this under `@media print` while `html[data-distill-printing]` is set.
 */
export const OFFSCREEN = {
  position: "absolute",
  left: 0,
  top: 0,
  width: 0,
  height: 0,
  overflow: "hidden",
  pointerEvents: "none",
} as const satisfies CSSProperties;

/** The page-width box inside the clipped container: the copy lays out as on an A4 page. */
export const OFFSCREEN_PAGE = { width: "210mm" } as const satisfies CSSProperties;
