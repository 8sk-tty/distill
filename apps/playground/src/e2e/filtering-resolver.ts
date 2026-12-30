// `resolver=filtering` of e2e.html. The usual mock resolver ignores `filters`; this one applies the `in` conditions, so
// that a spec can check the rows of an exported file (e2e/tests/integration-m2.spec.ts).
import type { Resolver } from "@8sk-tty/distill";

const REGIONS = ["North", "South", "East", "West"];

/** Twelve orders; every fourth one, from the first, is in the North. */
const ORDERS = Array.from({ length: 12 }, (_, i) => ({
  orderId: `ORD-${i + 1}`,
  customer: `Customer ${i + 1}`,
  region: REGIONS[i % 4]!,
  status: "paid",
  amount: 100 + i,
  orderedAt: `2026-02-${28 - i}T00:00:00Z`,
}));

export const filteringResolver: Resolver = async ({ page, pageSize, filters = [] }) => {
  const rows = ORDERS.filter((row: Record<string, unknown>) =>
    filters.every((filter) =>
      filter.conditions.every(
        (c) => c.op !== "in" || (c.value as unknown[]).includes(row[c.field]),
      ),
    ),
  );
  return { rows: rows.slice(page * pageSize, (page + 1) * pageSize), total: rows.length };
};
