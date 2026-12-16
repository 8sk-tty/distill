// Chart direction (m3.md 7-2a fallback, S1 probe): Recharts does not mirror under dir="rtl", so the chart interior
// is pinned to dir="ltr" while the block title, the legend and the notes keep the root direction. Server render of
// the print target only (on screen the plot mounts on the client and the server output is a skeleton): the screen
// side is checked in a browser by e2e/tests/legend.spec.ts.
import { describe, expect, test } from "bun:test";
import {
  monthColumns,
  monthRows,
  regionColumns,
  regionRows,
  renderChart,
} from "./chart-render-helper.tsx";

/** The opening tag of the first element that carries `attr`. */
function openingTagWith(html: string, attr: string): string {
  const at = html.indexOf(attr);
  expect(at).toBeGreaterThan(-1);
  const start = html.lastIndexOf("<", at);
  return html.slice(start, html.indexOf(">", at) + 1);
}

const cases = [
  {
    name: "bar",
    options: {
      props: { chartType: "bar", x: "month", series: [{ field: "sales" }, { field: "cost" }] },
    },
  },
  {
    name: "pie",
    options: {
      props: { chartType: "pie", x: "region", series: [{ field: "sales" }] },
      columns: regionColumns,
      rows: regionRows,
    },
  },
  {
    name: "donut with a centre value",
    options: {
      props: {
        chartType: "donut",
        x: "region",
        series: [{ field: "sales" }],
        centerValue: { value: 1000, label: "合計" },
      },
      columns: regionColumns,
      rows: regionRows,
    },
  },
];

describe("the chart interior is left-to-right whatever the page direction", () => {
  for (const { name, options } of cases) {
    for (const target of ["print"] as const) {
      test(`${name} (${target}): the plot box carries dir="ltr", the legend does not`, () => {
        const html = renderChart({
          columns: monthColumns,
          rows: monthRows,
          ...options,
          title: "売上",
          locale: "ar",
          target,
          mode: target === "print" ? "report" : "dashboard",
        });
        expect(openingTagWith(html, "data-distill-chart-plot")).toContain('dir="ltr"');
        if (html.includes("data-distill-chart-legend")) {
          expect(openingTagWith(html, "data-distill-chart-legend")).not.toContain("dir=");
        }
        if (html.includes("data-distill-chart-center")) {
          expect(openingTagWith(html, "data-distill-chart-center")).not.toContain("dir=");
        }
      });
    }
  }
});
