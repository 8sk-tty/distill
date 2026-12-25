import type { Resolver } from "@8sk-tty/distill";

const orders = [
  { id: "A-1", amount: 120 },
  { id: "A-2", amount: 180 },
  { id: "A-3", amount: 150 },
];

export const resolvers = {
  // `page` starts at 0; `total` is the number of all rows.
  orders: async ({ page, pageSize }) => ({
    rows: orders.slice(page * pageSize, (page + 1) * pageSize),
    total: orders.length,
  }),
} satisfies Record<string, Resolver>;
