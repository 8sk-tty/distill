import type { ResolveSpan } from "../internal/contracts.ts";

/**
 * Design ch.9 table. Precedence (ADR 0002): narrow / medium overrides > mode overrides
 * (`layout.dashboard` / `layout.report`) > base `colSpan` > 12. In v0.1 `layout.narrow` /
 * `layout.medium` (colSpan, order, hidden), `layout.slides` and `order` are accepted but not applied.
 *
 * - print tier is always a flow (the print tree and `target="print"` ignore the viewport), and
 *   keeps the prop mode's override.
 * - report is a flow on screen too: colSpan 1-6 half, 7-12 full; narrow is one full column.
 * - dashboard: wide uses colSpan as is; medium maps 1-6 to 6 of 12 and 7-12 to 12; narrow is 12.
 */
export const resolveSpan: ResolveSpan = (layout, mode, tier) => {
  const override = mode === "dashboard" ? layout?.dashboard?.colSpan : layout?.report?.colSpan;
  const span = override ?? layout?.colSpan ?? 12;
  const half = span <= 6;
  if (tier === "print") return { kind: "flow", width: half ? "half" : "full" };
  if (mode === "report") return { kind: "flow", width: tier === "narrow" || !half ? "full" : "half" };
  if (tier === "narrow") return { kind: "grid", span: 12 };
  if (tier === "medium") return { kind: "grid", span: half ? 6 : 12 };
  return { kind: "grid", span };
};
