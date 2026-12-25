// M10: chart texts of different kinds do not overlap (design v1/m10.md, known limit 22). One fixture per case:
// labels of different series (near lines, combo, grouped bars narrower than their text), adjacent small pie slices,
// an annotation over the labels of a stacked chart, and a reference line's text against the end category's value.
// Checked by the boxes the browser draws.
import { expect, test, type Page } from "@playwright/test";
import { e2eUrl } from "../fixtures/samples.ts";

const DOC_PATH = "/e2e-fixtures/m10-label-overlap.json";
const ROOT = "[data-distill-root]";

const chart = (id: string, chartType: string, series: string[], extra: object = {}) => ({
  id,
  type: "chart",
  title: id,
  dataset: id,
  props: {
    chartType,
    x: "x",
    series: series.map((field) => ({ field })),
    dataLabels: true,
    ...extra,
  },
});
const dataset = (rows: Record<string, string | number>[]) => ({
  type: "inline",
  columns: Object.keys(rows[0]!).map((key) => ({
    key,
    label: key,
    type: key === "x" ? "string" : "number",
  })),
  rows,
});

const months = (values: Record<string, number>[]) =>
  values.map((v, i) => ({ x: `M${i + 1}`, ...v }));

const CASES = [
  {
    name: "near lines",
    chart: chart("near-lines", "line", ["a", "b"]),
    rows: months([1, 2, 3, 4].map((i) => ({ a: 1000 + i * 100, b: 1010 + i * 100 }))),
  },
  {
    name: "combo",
    chart: chart("combo", "bar", [], {
      series: [
        { field: "a", type: "bar" },
        { field: "b", type: "line" },
      ],
    }),
    rows: months([1, 2, 3, 4].map((i) => ({ a: 1000 + i * 100, b: 1020 + i * 100 }))),
  },
  {
    name: "grouped bars narrower than their text",
    chart: chart("grouped", "bar", ["a", "b", "c"]),
    rows: months(
      [1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({
        a: 1_234_000 + i,
        b: 1_235_000 + i,
        c: 1_236_000 + i,
      })),
    ),
  },
  {
    name: "adjacent small pie slices",
    chart: chart("pie", "pie", ["a"]),
    rows: months([900, 25, 25, 25, 25].map((a) => ({ a }))),
  },
  {
    name: "annotation over a stacked segment's labels",
    chart: chart("stacked-note", "bar", ["a", "b"], {
      stacked: true,
      annotations: [{ x: "M2", series: "a", text: "Campaign started" }],
    }),
    rows: months([1, 2, 3].map(() => ({ a: 800, b: 130 }))),
  },
  {
    name: "reference line text against the end category",
    chart: chart("reference", "bar", ["a"], {
      referenceLines: [{ axis: "primary", value: 570, label: "Target value" }],
    }),
    rows: months([520, 900, 900, 900, 900, 900, 900, 900, 900, 900, 900, 900].map((a) => ({ a }))),
  },
];

const DOCUMENT = {
  version: "1",
  meta: { title: "Label overlap", locale: "en-US", timezone: "UTC" },
  datasets: Object.fromEntries(CASES.map((c) => [c.chart.id, dataset(c.rows)])),
  root: { id: "root", type: "grid", children: CASES.map((c) => c.chart) },
};

async function open(page: Page) {
  await page.setViewportSize({ width: 900, height: 900 });
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: DOCUMENT }));
  await page.goto(
    `${e2eUrl("clean/monthly-report", { width: 900 })}&docUrl=${encodeURIComponent(DOC_PATH)}`,
  );
  await expect(page.locator(ROOT).first()).toHaveAttribute("data-distill-ready", "true", {
    timeout: 30_000,
  });
}

/** The texts drawn in a chart, and the pairs whose boxes overlap. */
const texts = (page: Page, id: string) =>
  page.evaluate((id) => {
    const block = document.querySelector(`[data-distill-block="${id}"]`)!;
    const found = [
      ...block.querySelectorAll("[data-distill-chart-annotation] text"),
      // Recharts draws a reference line's text in a layer of its own, not inside the line's group
      ...block.querySelectorAll("text.recharts-label"),
      ...block.querySelectorAll("[data-distill-data-label]"),
    ];
    const all = [...new Set(found)].map((e) => {
      const { left, right, top, bottom } = e.getBoundingClientRect();
      return { text: e.textContent!, left, right, top, bottom };
    });
    const overlaps = all.flatMap((a, i) =>
      all
        .slice(i + 1)
        .filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
        .map((b) => `${a.text} / ${b.text}`),
    );
    return { texts: all.map((a) => a.text), overlaps };
  }, id);

for (const c of CASES) {
  test(`${c.name}: no two drawn texts overlap`, async ({ page }) => {
    await open(page);
    const block = page.locator(`[data-distill-block="${c.chart.id}"]`);
    await block.scrollIntoViewIfNeeded();
    await expect(block.locator("[data-distill-data-label]").first()).toBeVisible();
    const found = await texts(page, c.chart.id);
    expect(found.texts.length).toBeGreaterThan(1);
    expect(found.overlaps).toEqual([]);
  });
}
