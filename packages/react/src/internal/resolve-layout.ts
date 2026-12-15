import type { ResolveLayout } from "./contracts.ts";

/**
 * Precedence (ADR 0002 B): narrow / medium overrides > mode overrides > base colSpan, field by
 * field. Without a tier override the dashboard collapses to one column (narrow) or half / full
 * (medium). A report and the print tree only have half (6) and full (12), as in `resolveSpan`:
 * every colSpan, a tier override too, is snapped to one of them, and a report without a tier
 * override is one column when narrow. The print tree always uses `layout.report`.
 */
export const resolveLayout: ResolveLayout = (layout, mode, tier) => {
  const byMode = mode === "dashboard" && tier !== "print" ? layout?.dashboard : layout?.report;
  const byTier = tier === "narrow" || tier === "medium" ? layout?.[tier] : undefined;
  const flow = mode === "report" || tier === "print";
  const base = byMode?.colSpan ?? layout?.colSpan ?? 12;

  let span = base;
  if (tier === "narrow") span = 12;
  else if (tier === "medium" && !flow) span = base <= 6 ? 6 : 12;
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
