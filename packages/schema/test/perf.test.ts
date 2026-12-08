import { expect, test } from "bun:test";
import { safeParseDocument } from "../src/index.ts";

// Provisional budget (docs/status.md): a 50k-row inline document. The number is logged for the record.
test("parses a 50,000-row inline dataset", () => {
  const rows = Array.from({ length: 50_000 }, (_, i) => ({
    d: "2026-11-01",
    region: `r${i % 47}`,
    sales: i * 1.5,
    orders: i % 100,
    closed: i % 2 === 0,
    note: i % 10 === 0 ? null : "x",
  }));
  const doc = {
    version: "1",
    meta: { title: "perf" },
    datasets: {
      big: {
        type: "inline",
        columns: [
          { key: "d", type: "date" },
          { key: "region", type: "string" },
          { key: "sales", type: "number" },
          { key: "orders", type: "number" },
          { key: "closed", type: "boolean" },
          { key: "note", type: "string" },
        ],
        rows,
      },
    },
    root: { id: "root", type: "grid", children: [{ id: "t", type: "table", dataset: "big" }] },
  };
  const t0 = performance.now();
  const r = safeParseDocument(doc);
  const ms = performance.now() - t0;
  console.log(`safeParseDocument 50k rows: ${ms.toFixed(0)} ms`);
  expect(r.diagnostics).toEqual([]);
  expect(ms).toBeLessThan(3000);
});
