// A sparkline table that samples/clean/m4-sparklines.json does not cover: no `props.columns`, the CSV
// button on, a total row, and enough columns that equal widths would be narrower than a figure in print.
const months = ["m1", "m2", "m3", "m4"];
const extras = ["c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8"];

export const WIDE_DOC = {
  version: "1",
  minRenderer: "0.4.0",
  meta: { title: "Sparklines", locale: "en-US", timezone: "UTC" },
  datasets: {
    wide: {
      type: "inline",
      columns: [
        { key: "name", type: "string", label: "Name" },
        ...months.map((key) => ({ key, type: "number", label: key.toUpperCase() })),
        ...extras.map((key) => ({ key, type: "number", label: key.toUpperCase() })),
      ],
      rows: Array.from({ length: 12 }, (_, i) => ({
        name: `Item ${i + 1}`,
        ...Object.fromEntries(months.map((key, m) => [key, (i + 1) * (m + 1) - 6])),
        ...Object.fromEntries(extras.map((key, c) => [key, i + c])),
      })),
    },
  },
  root: {
    id: "root",
    type: "grid",
    children: [
      {
        id: "wide-table",
        type: "table",
        dataset: "wide",
        title: "Wide",
        props: {
          sparklines: [
            { key: "trend", label: "Trend", columns: months },
            { key: "bars", label: "Bars", columns: months, kind: "bar" },
          ],
          totalRow: { label: "Total", values: { c1: 66 } },
        },
      },
    ],
  },
};
