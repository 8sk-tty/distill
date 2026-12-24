// M8: value labels of one series that do not fit are thinned out (design v1/m8.md 3.9). A month of daily values at
// 900px, checked by the boxes the browser draws.
import { expect, test, type Page } from "@playwright/test";
import { e2eUrl } from "../fixtures/samples.ts";

const DOC_PATH = "/e2e-fixtures/m8-labels.json";
const ROOT = "[data-distill-root]";
const LABEL = "[data-distill-data-label]";

const rows = Array.from({ length: 31 }, (_, i) => ({
  date: `1/${i + 1}`,
  sales: 1_200_000 + i * 1_000,
  cost: 90_000 + i * 100,
}));
const chart = (id: string, chartType: string, extra: object = {}) => ({
  id,
  type: "chart",
  title: id,
  dataset: "d",
  props: {
    chartType,
    x: "date",
    series: [{ field: "sales" }, { field: "cost" }],
    dataLabels: true,
    ...extra,
  },
});
const CHARTS = [
  chart("line", "line"),
  chart("area", "area"),
  chart("bar", "bar", { series: [{ field: "sales" }] }),
  chart("stacked", "area", { stacked: true }),
];
const DOCUMENT = {
  version: "1",
  meta: { title: "Labels", locale: "en-US", timezone: "UTC" },
  datasets: {
    d: {
      type: "inline",
      columns: [
        { key: "date", label: "Date", type: "string" },
        { key: "sales", label: "Sales", type: "number" },
        { key: "cost", label: "Cost", type: "number" },
      ],
      rows,
    },
  },
  root: { id: "root", type: "grid", children: CHARTS },
};

async function open(page: Page, extra: { target?: "print"; dir?: "rtl" } = {}) {
  const { dir, ...options } = extra;
  await page.setViewportSize({ width: 900, height: 900 });
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: DOCUMENT }));
  await page.goto(
    `${e2eUrl("clean/monthly-report", { width: 900, ...options })}` +
      `&docUrl=${encodeURIComponent(DOC_PATH)}${dir ? `&dir=${dir}` : ""}`,
  );
  await expect(page.locator(ROOT).first()).toHaveAttribute("data-distill-ready", "true", {
    timeout: 30_000,
  });
}

/** Per chart: how many labels each series has, and the pairs of one series' labels whose boxes touch. */
const facts = (page: Page) =>
  page.evaluate(
    ({ label, ids }) =>
      ids.map((id) => {
        const block = document.querySelector(`[data-distill-block="${id}"]`)!;
        const texts = [...block.querySelectorAll(label)].map((e) => ({
          value: Number(e.textContent!.replaceAll(",", "")),
          box: e.getBoundingClientRect(),
        }));
        const series = [
          texts.filter((t) => t.value >= 1_000_000),
          texts.filter((t) => t.value < 1_000_000),
        ].filter((s) => s.length > 0);
        const overlaps = series.flatMap((s) => {
          const sorted = [...s].sort((a, b) => a.box.left - b.box.left);
          return sorted.slice(1).filter((t, i) => t.box.left < sorted[i]!.box.right);
        });
        return { id, counts: series.map((s) => s.length), overlaps: overlaps.length };
      }),
    { label: LABEL, ids: CHARTS.map((c) => c.id) },
  );

for (const [name, extra] of [
  ["screen", {}],
  ["right to left", { dir: "rtl" }],
  ["report print", { target: "print" }],
] as const) {
  test(`a month of daily values at 900px (${name}): no two labels of a series overlap`, async ({
    page,
  }) => {
    await open(page, extra);
    await expect(page.locator(LABEL).first()).toBeVisible();
    await expect.poll(async () => (await facts(page)).every((f) => f.counts.length > 0)).toBe(true);
    for (const { id, counts, overlaps } of await facts(page)) {
      for (const count of counts) {
        expect(count, id).toBeGreaterThan(1);
        expect(count, id).toBeLessThan(rows.length);
      }
      expect(overlaps, id).toBe(0);
    }
  });
}
