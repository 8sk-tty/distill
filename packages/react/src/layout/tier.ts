import { useEffect, useState } from "react";
import { TIER_BREAKPOINTS } from "../internal/contracts.ts";
import type { Target, Tier } from "../types.ts";

/** Width class of a box: narrow < 640 <= medium < 1024 <= wide. An unmeasurable width counts as wide. */
export function tierFromWidth(width: number): Exclude<Tier, "print"> {
  if (!Number.isFinite(width)) return "wide";
  if (width < TIER_BREAKPOINTS.narrow) return "narrow";
  if (width < TIER_BREAKPOINTS.medium) return "medium";
  return "wide";
}

/**
 * Tier of the renderer's own box (design ch.9), measured on the root element, not the viewport.
 * - `target="print"` is always "print" (fixed, no measuring).
 * - The server render and the first client render are "wide" (no hydration mismatch); the box is
 *   measured after mount with a ResizeObserver on the root (content box, the box a CSS container
 *   query uses), so it works with or without `container-type`.
 * - State changes only when the tier changes, never for a width change inside a tier.
 */
export function useTier(ref: { current: HTMLElement | null }, target: Target): Tier {
  const [measured, setMeasured] = useState<Exclude<Tier, "print">>("wide");
  const print = target === "print";
  useEffect(() => {
    if (print || typeof ResizeObserver === "undefined") return;
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (!entry) return;
      const width = entry.contentRect.width;
      // A box with no width is hidden (display: none): keep the last tier instead of flipping to narrow.
      if (width <= 0) return;
      setMeasured(tierFromWidth(width));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [print, ref]);
  return print ? "print" : measured;
}
