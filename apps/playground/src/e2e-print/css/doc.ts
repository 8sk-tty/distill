// Documents and probes shared by the print CSS fixtures (T2.2). Not a fixture module itself (the page only globs ./css/*.tsx).
import type { Theme } from "@8sk-tty/distill";

const months = Array.from({ length: 12 }, (_, i) => ({
  month: `2026-${String(i + 1).padStart(2, "0")}-01`,
  sales: 8_000_000 + i * 410_000 + (i % 3) * 120_000,
  mrr: 3_000_000 + i * 160_000,
}));

const orders = Array.from({ length: 70 }, (_, i) => ({
  orderId: `ORD-${String(i + 1).padStart(4, "0")}`,
  customer: `顧客 ${i + 1}`,
  plan: ["Starter", "Team", "Enterprise"][i % 3],
  amount: 12_000 + ((i * 7919) % 90_000),
}));

const kpi = (label: string, value: number) => ({
  label,
  value,
  format: { style: "currency", notation: "compact", maximumFractionDigits: 1 },
});

/** A report that needs several A4 pages: insight, KPIs, two full charts, two half charts, a long table (70 rows), markdown. */
export const reportDocument = {
  version: "1",
  meta: {
    title: "印刷 CSS 用レポート",
    generatedAt: "2026-12-01T00:00:00Z",
    locale: "ja-JP",
    currency: "JPY",
    timezone: "Asia/Tokyo",
  },
  datasets: {
    monthly: {
      type: "inline",
      columns: [
        { key: "month", label: "月", type: "date" },
        { key: "sales", label: "売上", type: "number" },
        { key: "mrr", label: "MRR", type: "number" },
      ],
      rows: months,
    },
    orders: {
      type: "inline",
      columns: [
        { key: "orderId", label: "受注ID", type: "string" },
        { key: "customer", label: "顧客", type: "string" },
        { key: "plan", label: "プラン", type: "string" },
        { key: "amount", label: "金額", type: "number", format: { style: "currency" } },
      ],
      rows: orders,
    },
  },
  root: {
    id: "root",
    type: "grid",
    children: [
      {
        id: "summary",
        type: "insight",
        title: "サマリー",
        props: {
          summary: "売上は堅調に推移。",
          highlights: [{ text: "MRR が過去最高" }],
          concerns: [{ text: "CPA が上昇" }],
        },
      },
      {
        id: "kpi",
        type: "kpi_grid",
        props: {
          items: [kpi("月間売上", 12_400_000), kpi("MRR", 4_900_000), kpi("年間売上", 118_000_000)],
        },
      },
      {
        id: "sales-full",
        type: "chart",
        title: "月次売上（全幅）",
        dataset: "monthly",
        layout: { colSpan: 12 },
        props: { chartType: "bar", x: "month", series: [{ field: "sales", label: "売上" }] },
      },
      {
        id: "sales-half",
        type: "chart",
        title: "売上（半幅）",
        dataset: "monthly",
        layout: { colSpan: 6 },
        props: { chartType: "bar", x: "month", series: [{ field: "sales", label: "売上" }] },
      },
      {
        id: "mrr-half",
        type: "chart",
        title: "MRR（半幅）",
        dataset: "monthly",
        layout: { colSpan: 6 },
        props: { chartType: "line", x: "month", series: [{ field: "mrr", label: "MRR" }] },
      },
      {
        id: "mrr-full",
        type: "chart",
        title: "MRR（全幅）",
        dataset: "monthly",
        layout: { colSpan: 12 },
        props: { chartType: "line", x: "month", series: [{ field: "mrr", label: "MRR" }] },
      },
      {
        id: "orders-table",
        type: "table",
        title: "受注明細（70 行）",
        dataset: "orders",
        print: { maxRows: 100 },
        props: {},
      },
      {
        id: "notes",
        type: "markdown",
        props: { content: "## 補足\n\n- 数値はすべてサンプル\n- 印刷 CSS の確認用" },
      },
    ],
  },
};

export const params = new URLSearchParams(location.search);

/** `?dark=1`: the host is dark (class on <html>), the Distill theme still has to print light. `?theme=shadcn` picks the shadcn chain. */
export function hostTheme(): Theme {
  if (params.get("dark") === "1") document.documentElement.classList.add("dark");
  return (params.get("theme") ?? "default") as Theme;
}

declare global {
  interface Window {
    __cssFixture?: { ready: boolean; errors: number };
  }
}

/** Probe for the specs: `window.__cssFixture.ready` once Distill reports ready. */
export function probe(): { onReady: (e: { errors: number }) => void } {
  window.__cssFixture = { ready: false, errors: 0 };
  return { onReady: ({ errors }) => Object.assign(window.__cssFixture!, { ready: true, errors }) };
}
