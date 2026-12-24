// M8: value labels of one series that do not fit are thinned out (design v1/m8.md 3.9). A month of daily values at
// 900px, checked by the boxes the browser draws; and the notes over the labels, which are raised whether or not their
// own label is written, stay put while the series animate.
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

test("a note on a point whose label is thinned out meets no label of the points beside it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 900 });
  await page.route(`**${DOC_PATH}`, (route) =>
    route.fulfill({
      json: {
        ...DOCUMENT,
        root: {
          ...DOCUMENT.root,
          children: [
            chart("flat", "line", {
              series: [{ field: "sales" }],
              annotations: [{ x: "1/2", series: "sales", text: "Campaign start" }],
            }),
          ],
        },
      },
    }),
  );
  await page.goto(
    `${e2eUrl("clean/monthly-report", { width: 900 })}&docUrl=${encodeURIComponent(DOC_PATH)}`,
  );
  await expect(page.locator('[data-distill-settled="success"]')).toBeAttached({ timeout: 30_000 });
  await expect(page.locator(LABEL).first()).toBeVisible();
  // the second day's own label is one of those left out
  await expect(page.locator(LABEL).filter({ hasText: "1,201,000" })).toHaveCount(0);
  const meeting = () =>
    page.evaluate((label) => {
      const note = [...document.querySelectorAll("[data-distill-chart-plot] svg text")]
        .find((e) => e.textContent === "Campaign start")!
        .getBoundingClientRect();
      return [...document.querySelectorAll(label)]
        .filter((e) => {
          const box = e.getBoundingClientRect();
          return (
            box.left < note.right &&
            box.right > note.left &&
            box.top < note.bottom &&
            box.bottom > note.top
          );
        })
        .map((e) => e.textContent);
    }, LABEL);
  await expect.poll(meeting).toEqual([]);
});

// Recharts takes the labels of an animating series back: the notes over them must not move meanwhile.
const DAYS = (n: number) => Array.from({ length: n }, (_, i) => `1/${i + 1}`);
/** `cost` inside the range of `sales` leaves the axis as it is, so only `cost` animates when its legend is used. */
const noted = (id: string, days: number, cost: number) => ({
  dataset: {
    type: "inline",
    columns: [
      { key: "date", label: "Date", type: "string" },
      { key: "sales", label: "Sales", type: "number" },
      { key: "cost", label: "Cost", type: "number" },
    ],
    rows: DAYS(days).map((date, i) => ({ date, sales: 1000 + (i % 2) * 1000, cost })),
  },
  block: {
    ...chart(id, "line"),
    dataset: id,
    props: {
      ...chart(id, "line").props,
      annotations: [
        { x: "1/1", series: "sales", text: "point note" },
        { x: "1/1", text: "category note" },
        // the second day's label is thinned out where the month is shown: this note is raised all the same
        { x: "1/2", series: "sales", text: "second note" },
      ],
    },
  },
});

for (const [name, days, cost] of [
  ["only the toggled series animates", 4, 1500],
  ["both series animate", 4, 9000],
  ["a month, one label thinned out", 31, 1500],
] as const) {
  test(`notes stay put while a legend entry is toggled: ${name}`, async ({ page }) => {
    const { dataset, block } = noted("notes", days, cost);
    await page.setViewportSize({ width: 900, height: 900 });
    await page.route(`**${DOC_PATH}`, (route) =>
      route.fulfill({
        json: {
          ...DOCUMENT,
          datasets: { notes: dataset },
          root: { ...DOCUMENT.root, children: [block] },
        },
      }),
    );
    await page.goto(
      `${e2eUrl("clean/monthly-report", { width: 900 })}&docUrl=${encodeURIComponent(DOC_PATH)}`,
    );
    const settled = page.locator('[data-distill-settled="success"]');
    await expect(settled).toBeAttached({ timeout: 30_000 });
    await page.waitForTimeout(1_000);
    for (const press of ["hide", "show"]) {
      // the height of each note on every frame, from before the click until the animation is over
      const seen = page.evaluate(async () => {
        const ys: Record<string, number[]> = {};
        const start = performance.now();
        while (performance.now() - start < 2_000) {
          await new Promise(requestAnimationFrame);
          for (const text of document.querySelectorAll("[data-distill-chart-plot] svg text")) {
            const note = text.textContent!;
            if (!note.endsWith(" note")) continue;
            const y = Math.round(Number(text.getAttribute("y")));
            const list = (ys[note] ??= []);
            if (list.at(-1) !== y) list.push(y);
          }
        }
        return ys;
      });
      await page.getByRole("button", { name: "Toggle Cost" }).click();
      const ys = await seen;
      expect(Object.keys(ys).sort(), press).toEqual(["category note", "point note", "second note"]);
      for (const [note, list] of Object.entries(ys)) {
        // where the axis changes, a note on a point goes with the point: one way only
        const sorted = [...list].sort((a, b) => a - b);
        const oneWay = [sorted, [...sorted].reverse()].some((w) => w.join() === list.join());
        expect(oneWay, `${press} ${note}: ${list.join(" → ")}`).toBe(true);
        if (cost < 2000 || note === "category note")
          expect(list, `${press} ${note}`).toHaveLength(1);
      }
    }
  });
}
