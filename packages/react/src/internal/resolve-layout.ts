import type { ResolveLayout } from "./contracts.ts";

/**
 * Precedence (ADR 0002 B): narrow / medium overrides > mode overrides > base colSpan, field by
 * field. Without a tier override the dashboard collapses to one column (narrow) or half / full
 * (medium). A report and the print tree only have half (6) and full (12), as in `resolveSpan`:
 * every colSpan, a tier override too, is snapped to one of them, and a report without a tier
 * override is one column when narrow. The print tree uses `layout.report` except for
 * slides.
 *
 * Slides (m4.md 3.1) are a 12-column grid on a fixed stage, in print too: `layout.slides` over the
 * base values, and no narrow / medium overrides.
 */
export const resolveLayout: ResolveLayout = (layout, mode, tier) => {
  const slides = mode === "slides";
  const byMode = slides
    ? layout?.slides
    : mode === "dashboard" && tier !== "print"
      ? layout?.dashboard
      : layout?.report;
  const byTier = !slides && (tier === "narrow" || tier === "medium") ? layout?.[tier] : undefined;
  const flow = !slides && (mode === "report" || tier === "print");
  const base = byMode?.colSpan ?? layout?.colSpan ?? 12;

  let span = base;
  if (tier === "narrow" && !slides) span = 12;
  else if (tier === "medium" && !flow && !slides) span = base <= 6 ? 6 : 12;
  span = byTier?.colSpan ?? span;
  if (flow) span = span <= 6 ? 6 : 12;

  return {
    span: Math.min(12, Math.max(1, Math.trunc(span))),
    order: byTier?.order ?? byMode?.order,
    hidden: byTier?.hidden === true,
    rowSpan: layout?.rowSpan,
    minHeight: layout?.minHeight,
  };
};
