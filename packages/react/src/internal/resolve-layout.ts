import type { ResolveLayout } from "./contracts.ts";

/**
 * Precedence (ADR 0002 B): narrow / medium overrides > mode overrides > base colSpan, field by
 * field. Without a tier override the dashboard collapses to one column (narrow) or half / full
 * (medium) like `resolveSpan`, and a report is one column when narrow. The print tree always uses
 * `layout.report`.
 */
export const resolveLayout: ResolveLayout = (layout, mode, tier) => {
  const byMode = mode === "dashboard" && tier !== "print" ? layout?.dashboard : layout?.report;
  const byTier = tier === "narrow" || tier === "medium" ? layout?.[tier] : undefined;
  const base = byMode?.colSpan ?? layout?.colSpan ?? 12;

  let span = base;
  if (tier === "narrow") span = 12;
  else if (tier === "medium" && mode === "dashboard") span = base <= 6 ? 6 : 12;

  return {
    span: byTier?.colSpan ?? span,
    order: byTier?.order ?? byMode?.order,
    hidden: byTier?.hidden === true,
  };
};
