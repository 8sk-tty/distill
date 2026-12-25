import type { ResolvedCondition, Resolver } from "@8sk-tty/distill";

const orders = [
  { id: "A-1", amount: 120 },
  { id: "A-2", amount: 180 },
  { id: "A-3", amount: 150 },
];
type Order = (typeof orders)[number];

// Only the columns listed here can be sorted and filtered.
function column(field: string): keyof Order {
  if (field !== "id" && field !== "amount") throw new Error(`知らない列です: ${field}`);
  return field;
}

function matches(order: Order, condition: ResolvedCondition): boolean {
  const value = order[column(condition.field)];
  switch (condition.op) {
    case "eq":
      return value === condition.value;
    case "in":
      return condition.value.includes(value);
    case "contains":
      return String(value).toLowerCase().includes(condition.value.toLowerCase());
    default:
      // `range` is for dates, and this source has none.
      throw new Error(`この列では使えない条件です: ${condition.op}`);
  }
}

export const resolvers = {
  // `page` starts at 0; `total` counts the rows that pass the filters.
  orders: async ({ page, pageSize, sort = [], filters = [] }) => {
    // A row passes a filter when any of its conditions matches, and must pass every filter.
    const found = orders.filter((order) =>
      filters.every((filter) => filter.conditions.some((c) => matches(order, c))),
    );
    const keys = sort.map(({ field, dir }) => [column(field), dir === "asc" ? 1 : -1] as const);
    found.sort((a, b) => {
      for (const [key, sign] of keys) {
        if (a[key] !== b[key]) return a[key] < b[key] ? -sign : sign;
      }
      return 0;
    });
    return { rows: found.slice(page * pageSize, (page + 1) * pageSize), total: found.length };
  },
} satisfies Record<string, Resolver>;
