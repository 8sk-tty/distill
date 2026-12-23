// Documents for e2e/tests/repeat.spec.ts (design v1/m6.md 3.2), served through `docUrl`.

/** R01 to R14: with `max` 12 the last two are left out. */
export const REGIONS = Array.from({ length: 14 }, (_, i) => `R${String(i + 1).padStart(2, "0")}`);
/** These have rows in February only, so the month filter's default (January) empties their replica. */
export const EMPTY_IN_JANUARY = ["R10", "R11", "R12"];

const column = (key: string, label: string, type: "string" | "number") => ({ key, label, type });

/** A bar chart per region (a chart that cross-filters by region), and a table the filter narrows. */
export const inlineRepeat = {
  version: "1",
  meta: { title: "Repeat e2e" },
  datasets: {
    sales: {
      type: "inline",
      columns: [
        column("region", "Region", "string"),
        column("month", "Month", "string"),
        column("product", "Product", "string"),
        column("sales", "Sales", "number"),
      ],
      rows: REGIONS.flatMap((region, i) =>
        (EMPTY_IN_JANUARY.includes(region) ? ["Feb"] : ["Jan", "Feb"]).flatMap((month) =>
          ["Pen", "Ink"].map((product, j) => ({ region, month, product, sales: 10 + i + j })),
        ),
      ),
    },
  },
  filters: [
    {
      id: "month",
      type: "select",
      label: "Month",
      options: ["Jan", "Feb"],
      defaultValue: "Jan",
      bindings: [{ dataset: "sales", field: "month" }],
    },
    {
      id: "pick",
      type: "select",
      label: "Picked region",
      options: REGIONS,
      bindings: [{ dataset: "sales", field: "region" }],
    },
  ],
  root: {
    id: "root",
    type: "grid",
    children: [
      {
        id: "by-region",
        type: "repeat",
        title: "Sales by region",
        dataset: "sales",
        props: {
          by: "region",
          max: 12,
          columns: 3,
          template: {
            id: "bars",
            type: "chart",
            props: {
              chartType: "bar",
              x: "product",
              series: [{ field: "sales" }],
              crossFilter: { filter: "pick", field: "region" },
            },
          },
        },
      },
      { id: "all", type: "table", dataset: "sales", props: {} },
    ],
  },
};

export const PLANS = Array.from({ length: 8 }, (_, i) => `Plan ${i + 1}`);

/** A table per plan over a `ref` dataset: each replica asks the resolver for its own rows. */
export const refRepeat = {
  version: "1",
  meta: { title: "Ref repeat e2e" },
  datasets: {
    orders: {
      type: "ref",
      sourceKey: "orders",
      columns: [column("plan", "Plan", "string"), column("amount", "Amount", "number")],
    },
  },
  root: {
    id: "root",
    type: "grid",
    children: [
      {
        id: "by-plan",
        type: "repeat",
        title: "Orders by plan",
        dataset: "orders",
        props: {
          by: "plan",
          values: PLANS,
          columns: 1,
          template: { id: "rows", type: "table", print: { maxRows: 3 }, props: {} },
        },
      },
    ],
  },
};

/** `lines` paragraphs, then a repeat of bar charts: moves the repeat's title down the printed page. */
export const tallRepeat = (lines: number) => ({
  version: "1",
  meta: { title: "Repeat print" },
  datasets: {
    sales: {
      type: "inline",
      columns: [
        column("region", "Region", "string"),
        column("month", "Month", "string"),
        column("sales", "Sales", "number"),
      ],
      rows: ["Alphaville", "Betaville", "Gammaville"].flatMap((region, i) =>
        ["Jan", "Feb"].map((month) => ({ region, month, sales: 10 + i })),
      ),
    },
  },
  root: {
    id: "root",
    type: "grid",
    children: [
      {
        id: "filler",
        type: "markdown",
        props: { content: Array.from({ length: lines }, (_, i) => `Filler ${i + 1}`).join("\n\n") },
      },
      {
        id: "tall",
        type: "repeat",
        title: "Repeatedtitle",
        dataset: "sales",
        props: {
          by: "region",
          template: {
            id: "t",
            type: "chart",
            props: { chartType: "bar", x: "month", series: [{ field: "sales" }] },
          },
        },
      },
    ],
  },
});
