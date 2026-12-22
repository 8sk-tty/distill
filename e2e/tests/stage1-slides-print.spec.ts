// Printed slides use the 12-column grid (m4.md 3.1), and a printed chart has a fixed pixel size:
// every chart must be no wider than the cell it is in.
import { expect, test } from "@playwright/test";
import { e2eUrl } from "../fixtures/samples.ts";

const DOC_PATH = "/e2e-fixtures/slides-narrow-charts.json";

const chart = (id: string, colSpan: number) => ({
  id,
  type: "chart",
  title: id,
  dataset: "d",
  layout: { colSpan },
  props: { chartType: "bar", x: "k", series: [{ field: "v", label: "v" }] },
});

const DOC = {
  version: "1",
  meta: { title: "narrow charts" },
  datasets: {
    d: {
      type: "inline",
      columns: [
        { key: "k", type: "string" },
        { key: "v", type: "number" },
      ],
      rows: [
        { k: "a", v: 1 },
        { k: "b", v: 2 },
      ],
    },
  },
  root: {
    id: "root",
    type: "grid",
    children: [
      chart("q1", 3),
      chart("q2", 3),
      chart("q3", 3),
      chart("q4", 3),
      {
        id: "row",
        type: "stack",
        props: { direction: "horizontal", gap: "lg" },
        children: [chart("s1", 12), chart("s2", 12), chart("s3", 12)],
      },
      { id: "cell", type: "grid", layout: { colSpan: 6 }, children: [chart("nested", 12)] },
    ],
  },
};

test("charts on a printed slide stay inside their cells", async ({ page }) => {
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: DOC }));
  const url = e2eUrl("clean/pie-chart", { mode: "slides", target: "print" });
  await page.goto(`${url}&docUrl=${encodeURIComponent(DOC_PATH)}`);
  await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-ready", "true");
  const charts = page.locator("[data-distill-root] svg.recharts-surface");
  await expect(charts).toHaveCount(8);
  const overflow = await charts.evaluateAll((all) =>
    all.map((svg) => {
      const frame = svg.closest("[data-distill-block]") as HTMLElement;
      const cell = frame.parentElement as HTMLElement;
      return Math.round(svg.getBoundingClientRect().right - cell.getBoundingClientRect().right);
    }),
  );
  expect(Math.max(...overflow)).toBeLessThanOrEqual(0);
});
