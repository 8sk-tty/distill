// Document of the T2.6 PDF fixtures (css/pdf.tsx). Not a fixture module itself (the page only globs ./css/*.tsx).
// ASCII-only labels so the PDF text the spec extracts is easy to match.
const months = Array.from({ length: 12 }, (_, i) => ({
  month: `2026-${String(i + 1).padStart(2, "0")}-01`,
  sales: 8_000_000 + i * 410_000 + (i % 3) * 120_000,
  mrr: 3_000_000 + i * 160_000,
}));

export const ORDER_ROWS = 70;
/** print.maxRows of the orders table: 40 of 70 rows are printed, 30 are omitted. */
export const ORDER_MAX_ROWS = 40;
export const REMOTE_ROWS = 5;
/** The remote resolver of the fixture waits this long before it answers. */
export const RESOLVER_DELAY_MS = 2000;

const orders = Array.from({ length: ORDER_ROWS }, (_, i) => ({
  orderId: `ORD-${String(i + 1).padStart(4, "0")}`,
  customer: `Customer ${String(i + 1).padStart(2, "0")}`,
  plan: ["Starter", "Team", "Enterprise"][i % 3],
  amount: 12_000 + ((i * 7919) % 90_000),
}));

const kpi = (label: string, value: number) => ({
  label,
  value,
  format: { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 },
});

/** A report that needs several A4 pages: insight, KPIs, charts, a 70-row table cut at 40 rows, a slow remote table, markdown. */
export const pdfDocument = {
  version: "1",
  meta: {
    title: "PDF fixture",
    generatedAt: "2026-12-01T00:00:00Z",
    locale: "en-US",
    currency: "USD",
    timezone: "UTC",
  },
  datasets: {
    monthly: {
      type: "inline",
      columns: [
        { key: "month", label: "Month", type: "date" },
        { key: "sales", label: "Sales", type: "number" },
        { key: "mrr", label: "MRR", type: "number" },
      ],
      rows: months,
    },
    orders: {
      type: "inline",
      columns: [
        { key: "orderId", label: "Order ID", type: "string" },
        { key: "customer", label: "Customer", type: "string" },
        { key: "plan", label: "Plan", type: "string" },
        { key: "amount", label: "Amount", type: "number" },
      ],
      rows: orders,
    },
    remote: {
      type: "ref",
      sourceKey: "slow",
      columns: [
        { key: "id", label: "Remote ID", type: "string" },
        { key: "value", label: "Remote Value", type: "number" },
      ],
    },
  },
  root: {
    id: "root",
    type: "grid",
    children: [
      {
        id: "summary",
        type: "insight",
        title: "Summary",
        props: {
          summary: "Sales stayed strong.",
          highlights: [{ text: "MRR at an all-time high" }],
          concerns: [{ text: "CPA is rising" }],
        },
      },
      {
        id: "kpi",
        type: "kpi_grid",
        props: {
          items: [
            kpi("Monthly sales", 12_400_000),
            kpi("MRR", 4_900_000),
            kpi("Annual sales", 118_000_000),
          ],
        },
      },
      {
        id: "view",
        type: "switch",
        title: "View",
        props: { control: "select", label: "View" },
        children: [
          {
            id: "alpha",
            type: "markdown",
            title: "Alpha view",
            props: { content: "ALPHA-BODY text" },
          },
          {
            id: "beta",
            type: "markdown",
            title: "Beta view",
            props: { content: "BETA-BODY text" },
          },
        ],
      },
      {
        id: "sales-full",
        type: "chart",
        title: "Monthly sales (full)",
        dataset: "monthly",
        layout: { colSpan: 12 },
        props: { chartType: "bar", x: "month", series: [{ field: "sales", label: "Sales" }] },
      },
      {
        id: "sales-half",
        type: "chart",
        title: "Sales (half)",
        dataset: "monthly",
        layout: { colSpan: 6 },
        props: { chartType: "bar", x: "month", series: [{ field: "sales", label: "Sales" }] },
      },
      {
        id: "mrr-half",
        type: "chart",
        title: "MRR (half)",
        dataset: "monthly",
        layout: { colSpan: 6 },
        props: { chartType: "line", x: "month", series: [{ field: "mrr", label: "MRR" }] },
      },
      {
        id: "orders-table",
        type: "table",
        title: "Orders (70 rows)",
        dataset: "orders",
        print: { maxRows: ORDER_MAX_ROWS },
        props: {},
      },
      {
        id: "remote-table",
        type: "table",
        title: "Remote (2 s resolver)",
        dataset: "remote",
        print: { maxRows: 20 },
        props: {},
      },
      { id: "notes", type: "markdown", props: { content: "## Notes\n\n- NOTES-LAST-BLOCK" } },
    ],
  },
};
