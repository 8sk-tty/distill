// The server side of /initial and /initial/slides, without a browser (`bun test`). The pages are
// covered by e2e/tests/next-initial-data.spec.ts.
import { describe, expect, test } from "bun:test";
import type { ResolverQuery } from "@8sk-tty/distill";
import dashboard from "../../../../../samples/clean/ref-table.json";
import { demoOrders } from "./orders";
import { prefetch } from "./prefetch";
import slides from "./slides/document.json";

describe("prefetch", () => {
  for (const [mode, document] of [
    ["dashboard", dashboard],
    ["slides", slides],
  ] as const) {
    test(`${mode}: asks the server's resolver for each first query and keeps its rows`, async () => {
      const asked: ResolverQuery[] = [];
      const data = await prefetch(document, mode, {
        orders: (query) => {
          asked.push(query);
          return demoOrders(query);
        },
      });
      expect(data).toHaveLength(1);
      expect(asked).toHaveLength(1);
      expect(asked[0]).toMatchObject({
        sourceKey: "orders",
        page: 0,
        purpose: "screen",
        sort: [{ field: "orderedAt", dir: "desc" }],
      });
      expect(data[0]?.query.datasetKey).toBe("orders");
      expect(data[0]?.result.rows).toHaveLength(asked[0]?.pageSize ?? -1);
      expect(data[0]?.result.total).toBe(1200);
    });
  }

  test("a source without a resolver is left to the renderer", async () => {
    expect(await prefetch(dashboard, "dashboard", {})).toEqual([]);
  });
});
