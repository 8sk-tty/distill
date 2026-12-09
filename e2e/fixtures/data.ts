// Data fixtures (owner: T0.4): 100k-row ref data, a slow resolver, and the 5 MB / 50k perf doc.
export const REF_TOTAL = 100_000;
export const SLOW_RESOLVER_DELAY_MS = 2_000;

/** A 50,000-row inline document (≈ 5 MB of JSON) for the provisional perf budget. */
export function perfDocument(rows = 50_000): unknown {
  const data = Array.from({ length: rows }, (_, i) => ({
    date: `2026-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 28) + 1).padStart(2, "0")}`,
    region: `地域${i % 47}`,
    product: `商品${i % 300}`,
    sales: (i * 7919) % 1_000_000,
    units: i % 500,
    margin: ((i * 31) % 100) / 100,
    note: i % 10 === 0 ? null : "通常",
  }));
  return {
    version: "1",
    meta: { title: "性能確認（5万行）", locale: "ja-JP", currency: "JPY" },
    datasets: {
      big: {
        type: "inline",
        columns: [
          { key: "date", type: "date" },
          { key: "region", type: "string" },
          { key: "product", type: "string" },
          { key: "sales", type: "number", format: { style: "currency" } },
          { key: "units", type: "number" },
          { key: "margin", type: "number", format: { style: "percent" } },
          { key: "note", type: "string" },
        ],
        rows: data,
      },
    },
    root: {
      id: "root",
      type: "grid",
      children: [{ id: "big-table", type: "table", title: "明細", dataset: "big" }],
    },
  };
}
