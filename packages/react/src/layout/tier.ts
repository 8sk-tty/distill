import { useEffect, useLayoutEffect, useState } from "react";
import { TIER_BREAKPOINTS } from "../internal/contracts.ts";
import type { Target, Tier } from "../types.ts";

/** Width class of a box: narrow < 640 <= medium < 1024 <= wide. An unmeasurable width counts as wide. */
export function tierFromWidth(width: number): Exclude<Tier, "print"> {
  if (!Number.isFinite(width)) return "wide";
  if (width < TIER_BREAKPOINTS.narrow) return "narrow";
  if (width < TIER_BREAKPOINTS.medium) return "medium";
  return "wide";
}

/** Layout effect on the client (measure before paint); a plain effect on the server (no React 18 warning). */
export const useIsomorphicLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

const px = (v: string) => Number.parseFloat(v) || 0;

/** Content-box width of an element (the box a CSS container query uses). */
function contentWidth(el: HTMLElement): number {
  const rect = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  return (
    rect.width -
    px(style.paddingLeft) -
    px(style.paddingRight) -
    px(style.borderLeftWidth) -
    px(style.borderRightWidth)
  );
}

/**
 * Tier of the renderer's own box (design ch.9), measured on the root element, not the viewport.
 * - `target="print"` is always "print" (fixed, no measuring).
 * - The server render and the first client render are "wide" (no hydration mismatch). On the client the
 *   box is measured synchronously in a layout effect, before the first paint, so a narrow box never
 *   paints the wide layout; a ResizeObserver on the root (content box) follows later size changes, so it
 *   works with or without `container-type`.
 * - State changes only when the tier changes, never for a width change inside a tier.
 */
export function useTier(ref: { current: HTMLElement | null }, target: Target): Tier {
  const [measured, setMeasured] = useState<Exclude<Tier, "print">>("wide");
  const print = target === "print";
  useIsomorphicLayoutEffect(() => {
    if (print) return;
    const el = ref.current;
    if (!el) return;
    // A box with no width is hidden (display: none): keep the last tier instead of flipping to narrow.
    const apply = (width: number) => {
      if (width > 0) setMeasured(tierFromWidth(width));
    };
    apply(contentWidth(el));
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry) apply(entry.contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [print, ref]);
  return print ? "print" : measured;
}
