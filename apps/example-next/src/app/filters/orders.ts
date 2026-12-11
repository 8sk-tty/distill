// A resolver that applies filters. It stands in for your API, which would turn the conditions into a
// database query: map `field` to a column with an allow list, pass the values as parameters, and
// reject an `op` you do not know.
import type { ResolvedCondition, Resolver } from "@8sk-tty/distill";

const REGIONS = ["North", "South", "East", "West"];
const STATUSES = ["open", "paid", "refunded"];

/** Ten orders a month from December 2026 back to January 2025, newest first. */
const ORDERS = Array.from({ length: 240 }, (_, i) => {
  const month = 23 - Math.floor(i / 10);
  const mm = String((month % 12) + 1).padStart(2, "0");
  const dd = String(28 - (i % 10) * 2).padStart(2, "0");
  return {
    orderId: `ORD-${10240 - i}`,
    customer: `Customer ${240 - i}`,
    region: REGIONS[i % REGIONS.length] ?? "North",
    status: STATUSES[i % STATUSES.length] ?? "open",
    amount: ((i * 7919) % 9000) + 100,
    orderedAt: `${2025 + Math.floor(month / 12)}-${mm}-${dd}T09:00:00+09:00`,
  };
});

type Order = (typeof ORDERS)[number];

/** The columns a filter may name. */
const FILTERABLE: Record<string, (order: Order) => string> = {
  customer: (order) => order.customer,
  region: (order) => order.region,
  status: (order) => order.status,
  orderedAt: (order) => order.orderedAt,
};

function matches(order: Order, condition: ResolvedCondition): boolean {
  const column = Object.hasOwn(FILTERABLE, condition.field) && FILTERABLE[condition.field];
  if (!column) throw new Error(`cannot filter by "${condition.field}"`);
  const value = column(order);
  switch (condition.op) {
    case "eq":
      return value === condition.value;
    case "in":
      return condition.value.includes(value);
    case "contains":
      return value.toLowerCase().includes(condition.value.toLowerCase());
    case "range": {
      const { gte, lt } = condition.value;
      const at = Date.parse(value);
      return (
        (gte === undefined || at >= Date.parse(gte)) && (lt === undefined || at < Date.parse(lt))
      );
    }
    default:
      throw new Error("unknown filter operator");
  }
}

/** The columns a header click may sort by. Another `field` is ignored. */
const SORTABLE: Record<string, (order: Order) => string | number> = {
  ...FILTERABLE,
  orderId: (order) => order.orderId,
  amount: (order) => order.amount,
};

export const orders: Resolver = async ({ page, pageSize, filters = [], sort = [], purpose }) => {
  // The values of `purpose` can grow in later versions: refuse the ones you do not know.
  if (purpose !== "screen" && purpose !== "print" && purpose !== "export") {
    throw new Error("unknown purpose");
  }
  // A row must pass every filter, and passes a filter if it matches any of its conditions.
  const rows = ORDERS.filter((order) =>
    filters.every((filter) => filter.conditions.some((condition) => matches(order, condition))),
  );
  // Sort before slicing, so the order holds across pages. `sort` is stable: ties keep their order.
  const keys = sort.flatMap(({ field, dir }) => {
    const get = Object.hasOwn(SORTABLE, field) ? SORTABLE[field] : undefined;
    return get ? [{ get, sign: dir === "desc" ? -1 : 1 }] : [];
  });
  rows.sort((a, b) => {
    for (const { get, sign } of keys) {
      const [x, y] = [get(a), get(b)];
      if (x !== y) return x < y ? -sign : sign;
    }
    return 0;
  });
  return { rows: rows.slice(page * pageSize, (page + 1) * pageSize), total: rows.length };
};
