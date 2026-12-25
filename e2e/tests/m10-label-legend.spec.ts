// M10: switching series off and on in the legend leaves the chart as it was. Recharts lays out and draws its items in
// the order they register: a series that comes back must not move to the end of it, because the value labels' places
// (label-layout.ts), the stacks and the line on top all go by the series' own order.
import { expect, type Locator, type Page, test } from "@playwright/test";
import { e2eUrl } from "../fixtures/samples.ts";

const DOC_PATH = "/e2e-fixtures/m10-label-legend.json";
const FIELDS = ["a", "b", "c"];

// a is 40, 41, 42; b is 50, 51, 52; c is 60, 61, 62: a label's text says its series and row
const ROWS = [0, 1, 2].map((i) => ({ x: `M${i + 1}`, a: 40 + i, b: 50 + i, c: 60 + i }));
const POINTS = [0, 1, 2].map((i) => ({ x: i + 1, a: 40 + i, b: 41 + i, c: 42 + i }));

type Series = { field: string; type?: "bar" | "line" };
const PLAIN: Series[] = FIELDS.map((field) => ({ field }));

const document_ = (chartType: string, series: Series[], extra: object = {}) => {
  const rows = chartType === "scatter" ? POINTS : ROWS;
  return {
    version: "1",
    meta: { title: "Legend order", locale: "en-US", timezone: "UTC" },
    datasets: {
      d: {
        type: "inline",
        columns: Object.keys(rows[0]!).map((key) => ({
          key,
          label: key,
          type: typeof rows[0]![key as "x"] === "string" ? "string" : "number",
        })),
        rows,
      },
    },
    root: {
      id: "root",
      type: "grid",
      children: [
        {
          id: "c",
          type: "chart",
          title: "c",
          dataset: "d",
          props: { chartType, x: "x", series, dataLabels: true, ...extra },
        },
      ],
    },
  };
};

const chart = (page: Page) => page.locator('[data-distill-block="c"]').first();
const entry = (page: Page, field: string) =>
  chart(page).locator("[data-distill-legend-item]").nth(FIELDS.indexOf(field));

async function open(page: Page, doc: object, hidden: string[] = []) {
  await page.unroute(`**${DOC_PATH}`);
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: doc }));
  const state = hidden.length
    ? `&hiddenSeries=${encodeURIComponent(JSON.stringify({ c: hidden }))}`
    : "";
  await page.setViewportSize({ width: 900, height: 900 });
  await page.goto(
    `${e2eUrl("clean/monthly-report", { width: 900 })}&docUrl=${encodeURIComponent(DOC_PATH)}${state}`,
  );
  await expect(chart(page).locator("[data-distill-chart]")).toHaveAttribute(
    "data-distill-settled",
    "success",
    { timeout: 30_000 },
  );
  await page.evaluate(() => document.fonts.ready);
}

/** Every shape and text of the plot, in drawing order. Ids are left out: they are new on every mount. */
const drawing = (block: Locator) =>
  block
    .locator("svg.recharts-surface")
    .evaluate((svg) =>
      [...svg.querySelectorAll("path, circle, rect, text")]
        .filter((e) => e.closest("defs, clipPath") === null)
        .map((e) =>
          [
            e.tagName,
            ...["fill", "stroke", "d", "x", "y", "cx", "cy", "width", "height"].map(
              (name) => e.getAttribute(name) ?? "",
            ),
            e.tagName === "text" ? e.textContent : "",
          ].join("|"),
        ),
    );

/** Each value label against the bar Recharts drew for the same series and row. */
async function expectLabelsOnBars(page: Page, stacked: boolean, fields: string[]) {
  const found = await chart(page)
    .locator("svg.recharts-surface")
    .evaluate((svg) => {
      const number = (e: Element, name: string) => Number(e.getAttribute(name));
      return {
        bars: [...svg.querySelectorAll("path.recharts-rectangle[fill^='var(--ds-series-']")].map(
          (e) => ({
            series: Number(/series-(\d)/.exec(e.getAttribute("fill")!)![1]) - 1,
            x: number(e, "x"),
            y: number(e, "y"),
            width: number(e, "width"),
            height: number(e, "height"),
          }),
        ),
        labels: [...svg.querySelectorAll("[data-distill-data-label]")].map((e) => ({
          value: Number(e.textContent),
          x: number(e, "x"),
          y: number(e, "y"),
        })),
      };
    });
  const barLabels = found.labels.filter((l) =>
    fields.includes(FIELDS[Math.floor((l.value - 40) / 10)]!),
  );
  expect(barLabels).toHaveLength(fields.length * ROWS.length);
  for (const label of barLabels) {
    const series = Math.floor((label.value - 40) / 10);
    const row = label.value % 10;
    const bar = found.bars.filter((b) => b.series === series).sort((l, r) => l.x - r.x)[row]!;
    expect(Math.abs(label.x - (bar.x + bar.width / 2)), `x of ${label.value}`).toBeLessThan(1);
    if (stacked) {
      expect(label.y, `y of ${label.value}`).toBeGreaterThan(bar.y);
      expect(label.y, `y of ${label.value}`).toBeLessThan(bar.y + bar.height);
    } else {
      expect(label.y, `y of ${label.value}`).toBeLessThan(bar.y);
      expect(label.y, `y of ${label.value}`).toBeGreaterThan(bar.y - 12);
    }
  }
}

async function toggle(page: Page, field: string, shown: boolean) {
  await entry(page, field).click();
  await expect(entry(page, field)).toHaveAttribute("aria-pressed", String(shown));
}

const SEQUENCES = [
  {
    name: "the first series off and on",
    clicks: [
      ["a", false],
      ["a", true],
    ],
  },
  {
    name: "two off and on again in the reverse order",
    clicks: [
      ["a", false],
      ["b", false],
      ["b", true],
      ["a", true],
    ],
  },
] as const;

const CASES: {
  name: string;
  type: string;
  series: Series[];
  extra?: object;
  /** The series drawn as bars, whose labels are compared with them. */
  bars?: string[];
}[] = [
  { name: "grouped bars", type: "bar", series: PLAIN, bars: FIELDS },
  { name: "stacked bars", type: "bar", series: PLAIN, extra: { stacked: true }, bars: FIELDS },
  {
    name: "combo",
    type: "bar",
    series: [{ field: "a" }, { field: "b", type: "line" }, { field: "c" }],
    bars: ["a", "c"],
  },
  { name: "lines", type: "line", series: PLAIN },
  { name: "areas", type: "area", series: PLAIN },
  { name: "stacked areas", type: "area", series: PLAIN, extra: { stacked: true } },
  { name: "scatter", type: "scatter", series: PLAIN },
];

test.describe("without animation", () => {
  test.use({ reducedMotion: "reduce" });
  for (const c of CASES) {
    for (const sequence of SEQUENCES) {
      test(`${c.name}: ${sequence.name}`, async ({ page }) => {
        await open(page, document_(c.type, c.series, c.extra));
        const before = await drawing(chart(page));
        for (const [field, shown] of sequence.clicks) await toggle(page, field, shown);
        await expect.poll(() => drawing(chart(page))).toEqual(before);
        if (c.bars) await expectLabelsOnBars(page, c.extra !== undefined, c.bars);
      });
    }
  }

  for (const c of CASES.filter((c) => ["grouped bars", "lines"].includes(c.name))) {
    test(`${c.name}: a series hidden from the start and then shown`, async ({ page }) => {
      const doc = document_(c.type, c.series, c.extra);
      await open(page, doc);
      const whole = await drawing(chart(page));
      await open(page, doc, ["a"]);
      await toggle(page, "a", true);
      await expect.poll(() => drawing(chart(page))).toEqual(whole);
      if (c.bars) await expectLabelsOnBars(page, false, c.bars);
    });
  }
});

test.describe("with animation", () => {
  test.use({ reducedMotion: "no-preference" });
  test("combo: two off and on again in the reverse order", async ({ page }) => {
    const c = CASES.find((c) => c.name === "combo")!;
    await open(page, document_(c.type, c.series));
    // the drawing is whole once the entry animation has written the labels
    await expect(chart(page).locator("[data-distill-data-label]")).toHaveCount(9);
    await page.waitForTimeout(1500);
    const before = await drawing(chart(page));
    for (const [field, shown] of SEQUENCES[1].clicks) await toggle(page, field, shown);
    await expect.poll(() => drawing(chart(page)), { timeout: 10_000 }).toEqual(before);
    await expectLabelsOnBars(page, false, c.bars!);
  });
});
