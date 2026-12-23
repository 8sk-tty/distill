// The demo resolver of `orders`, shared by the Server Components (/initial, /initial/slides) and the
// client views. In your app the server side reads the database and checks who is asking.
import type { Resolver } from "@8sk-tty/distill";

export const demoOrders: Resolver = async ({ page, pageSize }) => {
  const total = 1200;
  const start = page * pageSize;
  const rows = Array.from({ length: Math.max(0, Math.min(pageSize, total - start)) }, (_, k) => {
    const i = start + k;
    return {
      orderId: `ORD-${10000 + i}`,
      customer: `顧客 ${i + 1}`,
      plan: ["Starter", "Pro", "Enterprise"][i % 3] ?? "Pro",
      amount: ((i * 7919) % 90000) + 10000,
      orderedAt: "2026-11-30T09:00:00+09:00",
    };
  });
  return { rows, total };
};
