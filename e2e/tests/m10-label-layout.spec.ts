// M10: the layout of a chart's texts in the browser (label-layout.ts, label-placement.ts).
//   - the places computed for bar labels against the bars Recharts draws: a copy of its bar layout must not drift
//   - hidden series, filters and new sizes move the labels, never the annotations
//   - number badges, stacked areas and pie labels at the chart's edges
//   - the print copy, slides and `repeat` write the labels the screen writes at the same width
import { expect, type Page, test } from "@playwright/test";
import m3Charts from "../../samples/clean/m3-charts.json" with { type: "json" };
import { e2eUrl, type PageOptions } from "../fixtures/samples.ts";

const DOC_PATH = "/e2e-fixtures/m10-label-layout.json";
const READY = '[data-distill-root][data-distill-ready="true"]';
const LABEL = "[data-distill-data-label]";

type Row = Record<string, string | number>;

const dataset = (rows: Row[]) => ({
  type: "inline",
  columns: Object.keys(rows[0]!).map((key) => ({
    key,
    label: key,
    type: typeof rows[0]![key] === "string" ? "string" : "number",
  })),
  rows,
});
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
const document_ = (children: object[], datasets: Record<string, Row[]>, extra: object = {}) => ({
  version: "1",
  meta: { title: "Label layout", locale: "en-US", timezone: "UTC" },
  datasets: Object.fromEntries(Object.entries(datasets).map(([id, rows]) => [id, dataset(rows)])),
  root: { id: "root", type: "grid", children },
  ...extra,
});

const rows = (n: number, at: (i: number) => Record<string, string | number>): Row[] =>
  Array.from({ length: n }, (_, i) => ({ x: `M${i + 1}`, ...at(i) }));

async function open(page: Page, doc: object, options: PageOptions = {}) {
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: doc }));
  await page.goto(
    `${e2eUrl("clean/monthly-report", options)}&docUrl=${encodeURIComponent(DOC_PATH)}`,
  );
  await expect(page.locator(READY).first()).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => document.fonts.ready);
}

const block = (page: Page, id: string) => page.locator(`[data-distill-block="${id}"]`).first();
const labelTexts = async (page: Page, id: string) =>
  (await block(page, id).locator(LABEL).allTextContents()).sort();

/** The pairs of drawn texts (value labels, annotations and their badges, reference texts) whose boxes overlap. */
const overlaps = (page: Page, id: string) =>
  block(page, id).evaluate((root) => {
    const found = root.querySelectorAll(
      "[data-distill-data-label], [data-distill-chart-annotation] text, [data-distill-chart-annotation] circle, text.recharts-label",
    );
    const all = [...found].map((e) => ({
      text: e.textContent!,
      note: e.closest("[data-distill-chart-annotation]"),
      box: e.getBoundingClientRect(),
    }));
    return all.flatMap((a, i) =>
      all
        .slice(i + 1)
        .filter(
          (b) =>
            // a badge holds its own number
            !(a.note !== null && a.note === b.note) &&
            a.box.left < b.box.right &&
            b.box.left < a.box.right &&
            a.box.top < b.box.bottom &&
            b.box.top < a.box.bottom,
        )
        .map((b) => `${a.text} / ${b.text}`),
    );
  });

// The labels' `x` and `y` are what label-layout.ts computed; the paths are what Recharts drew.
test.describe("computed bar label places against the drawn bars", () => {
  const CASES = [
    {
      name: "grouped, bars capped at 48px",
      chart: chart("bars", "bar", ["a", "b", "c"]),
      rows: rows(2, (i) => ({ a: 5 + i, b: 7 + i, c: 9 + i })),
    },
    {
      name: "grouped, bars narrower than the cap",
      chart: chart("bars", "bar", ["a", "b", "c"]),
      rows: rows(7, (i) => ({ a: 2 + i, b: 3 + i, c: 4 + i })),
    },
    {
      name: "stacked",
      chart: chart("bars", "bar", ["a", "b"], { stacked: true }),
      rows: rows(5, (i) => ({ a: 30 + i, b: 40 + i })),
    },
    {
      name: "negative",
      chart: chart("bars", "bar", ["a", "b"]),
      rows: rows(5, (i) => ({ a: -40 - i, b: 30 + i })),
    },
  ];

  for (const c of CASES) {
    test(c.name, async ({ page }) => {
      await page.setViewportSize({ width: 900, height: 900 });
      await open(page, document_([c.chart], { bars: c.rows }), { width: 900 });
      const marks = c.rows.length * c.chart.props.series.length;
      await expect(block(page, "bars").locator(LABEL)).toHaveCount(marks);
      const stacked = "stacked" in c.chart.props;
      const found = await block(page, "bars").evaluate((root) => ({
        labels: [...root.querySelectorAll("[data-distill-data-label]")].map((e) => ({
          x: Number(e.getAttribute("x")),
          y: Number(e.getAttribute("y")),
          value: Number(e.textContent),
        })),
        bars: [...root.querySelectorAll<SVGGraphicsElement>(".recharts-bar-rectangle path")].map(
          (e) => {
            const { x, y, width, height } = e.getBBox();
            return { x: x + width / 2, top: y, bottom: y + height };
          },
        ),
      }));
      expect(found.bars).toHaveLength(marks);
      const order = <T extends { x: number; y?: number; top?: number }>(list: T[]) =>
        [...list].sort((a, b) =>
          Math.abs(a.x - b.x) > 1 ? a.x - b.x : (a.y ?? a.top!) - (b.y ?? b.top!),
        );
      const bars = order(found.bars);
      order(found.labels).forEach((label, i) => {
        const bar = bars[i]!;
        // a negative bar's label goes under its end, or inside the bar where the plot has no room under it
        const baselines = stacked
          ? [(bar.top + bar.bottom) / 2 + 4]
          : label.value < 0
            ? [bar.bottom + 12, bar.bottom - 4]
            : [bar.top - 4];
        const off = Math.min(...baselines.map((at) => Math.abs(label.y - at)));
        expect(Math.abs(label.x - bar.x), `x of label ${i}`).toBeLessThanOrEqual(0.5);
        expect(off, `baseline of label ${i}`).toBeLessThanOrEqual(0.5);
      });
    });
  }
});

test("a series hidden in the legend gives the others' labels back and moves no annotation", async ({
  page,
}) => {
  const lines = chart("lines", "line", ["a", "b"], {
    annotations: [{ x: "M2", text: "Campaign" }],
  });
  await page.setViewportSize({ width: 900, height: 900 });
  await open(
    page,
    document_([lines], { lines: rows(4, (i) => ({ a: 1000 + i * 100, b: 1005 + i * 100 })) }),
    { width: 900 },
  );
  const labels = block(page, "lines").locator(LABEL);
  const note = block(page, "lines").locator("[data-distill-chart-annotation] text");
  await expect(labels.first()).toBeAttached();
  await expect.poll(async () => (await labels.allTextContents()).join()).not.toContain("1,005");
  const place = async () => [await note.getAttribute("x"), await note.getAttribute("y")];
  const before = await place();

  await block(page, "lines").locator("button[aria-pressed]").first().click();
  await expect.poll(async () => (await labels.allTextContents()).join()).toContain("1,005");
  expect(await place()).toEqual(before);
  expect(await overlaps(page, "lines")).toEqual([]);
});

test("a number badge on a narrow chart takes its place before the value labels", async ({
  page,
}) => {
  // the badge is raised over the point of `b`, to where the label of the `a` just above it would be
  const lines = chart("badges", "line", ["a", "b"], {
    annotations: [{ x: "M2", series: "b", text: "Campaign started" }],
  });
  await page.setViewportSize({ width: 390, height: 844 });
  const data = rows(6, (i) => ({ a: i === 1 ? 620 : 900 + i, b: 500 + i * 20 }));
  await open(page, document_([lines], { badges: data }));
  await expect(
    block(page, "badges").locator("[data-distill-chart-annotation] circle").first(),
  ).toBeVisible();
  await expect(block(page, "badges").locator(LABEL)).toHaveCount(11);
  expect(await labelTexts(page, "badges")).not.toContain("620");
  expect(await overlaps(page, "badges")).toEqual([]);
});

test("stacked area labels keep clear of an annotation and of each other", async ({ page }) => {
  const areas = chart("areas", "area", ["a", "b"], {
    stacked: true,
    annotations: [{ x: "M2", series: "a", text: "Campaign started" }],
  });
  await page.setViewportSize({ width: 900, height: 900 });
  await open(page, document_([areas], { areas: rows(4, () => ({ a: 800, b: 150 })) }), {
    width: 900,
  });
  const labels = block(page, "areas").locator(LABEL);
  await expect(labels.first()).toBeAttached();
  await expect.poll(() => labels.count()).toBeLessThan(8);
  expect(await labels.count()).toBeGreaterThan(4);
  expect(await overlaps(page, "areas")).toEqual([]);
});

test("pie labels stay inside the chart and apart at its sides", async ({ page }) => {
  const pie = chart("pie", "pie", ["a"]);
  await page.setViewportSize({ width: 390, height: 844 });
  await open(
    page,
    document_([pie], {
      pie: rows(8, (i) => ({ a: [40, 5, 5, 5, 30, 5, 5, 5][i]! * 1_000_000 })),
    }),
  );
  await expect(block(page, "pie").locator(LABEL).first()).toBeAttached();
  const outside = await block(page, "pie").evaluate((root) => {
    const bounds = root.querySelector("svg.recharts-surface")!.getBoundingClientRect();
    return [...root.querySelectorAll("[data-distill-data-label]")]
      .filter((e) => {
        const b = e.getBoundingClientRect();
        return b.left < bounds.left - 0.5 || b.right > bounds.right + 0.5;
      })
      .map((e) => e.textContent);
  });
  expect(outside).toEqual([]);
  expect(await overlaps(page, "pie")).toEqual([]);
});

// Seven-digit values about level: which of twelve labels are written goes by the bars' width.
const GROUP_ROWS = rows(4, (i) => ({
  a: 1_234_000 + i,
  b: 1_235_000 + i,
  c: 1_236_000 + i,
}));
const GROUPED = document_([chart("grouped", "bar", ["a", "b", "c"])], { grouped: GROUP_ROWS });

const svgWidth = (page: Page, id: string) =>
  block(page, id)
    .locator("svg.recharts-surface")
    .first()
    .evaluate((e) => Number(e.getAttribute("width")));

/** The labels the screen writes in a chart `width` px wide. */
async function onScreen(page: Page, doc: object, id: string, width: number) {
  await page.setViewportSize({ width: 1600, height: 900 });
  await open(page, doc, { width: 900 });
  const around = 900 - (await svgWidth(page, id));
  await open(page, doc, { width: width + around });
  await expect.poll(() => svgWidth(page, id)).toBe(width);
  await expect(block(page, id).locator(LABEL).first()).toBeAttached();
  return labelTexts(page, id);
}

for (const [name, options] of [
  ["the print copy", { target: "print", width: 700 }],
  ["slides", { mode: "slides" }],
] as const) {
  test(`${name} writes the labels the screen writes at the same width`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await open(page, GROUPED, options);
    await expect(block(page, "grouped").locator(LABEL).first()).toBeAttached();
    const width = await svgWidth(page, "grouped");
    const written = await labelTexts(page, "grouped");
    // some are left out at this width, or the comparison would say nothing
    expect(written.length).toBeLessThan(12);
    expect(await onScreen(page, GROUPED, "grouped", width)).toEqual(written);
  });
}

test("a chart inside `repeat` writes the labels it writes on its own", async ({ page }) => {
  const repeat = {
    id: "each",
    type: "repeat",
    dataset: "grouped",
    props: {
      by: "g",
      values: ["only"],
      columns: 1,
      template: {
        id: "replica",
        type: "chart",
        props: chart("grouped", "bar", ["a", "b", "c"]).props,
      },
    },
  };
  const doc = document_([repeat], { grouped: GROUP_ROWS.map((r) => ({ ...r, g: "only" })) });
  await page.setViewportSize({ width: 1600, height: 900 });
  await open(page, doc, { width: 700 });
  await expect(block(page, "each").locator(LABEL).first()).toBeAttached();
  const width = await svgWidth(page, "each");
  const written = await labelTexts(page, "each");
  expect(written.length).toBeLessThan(12);
  expect(await onScreen(page, GROUPED, "grouped", width)).toEqual(written);
});

test("a new size lays the labels out again", async ({ page }) => {
  const doc = document_([chart("grouped", "bar", ["a", "b", "c"])], {
    grouped: rows(4, (i) => ({ a: 12_340 + i, b: 12_350 + i, c: 12_360 + i })),
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, doc);
  const labels = block(page, "grouped").locator(LABEL);
  await expect(labels).toHaveCount(12);
  await page.setViewportSize({ width: 420, height: 900 });
  await expect.poll(() => labels.count()).toBeLessThan(12);
  await expect.poll(() => overlaps(page, "grouped")).toEqual([]);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(labels).toHaveCount(12);
});

test("a filter change lays the labels out again", async ({ page }) => {
  const doc = document_(
    [chart("lines", "line", ["a", "b"])],
    {
      lines: rows(4, (i) => ({
        g: i < 2 ? "far" : "near",
        a: 1000 + i,
        b: i < 2 ? 400 + i : 1002 + i,
      })),
    },
    {
      filters: [
        {
          id: "g",
          type: "select",
          label: "Group",
          options: ["far", "near"],
          bindings: [{ dataset: "lines", field: "g" }],
        },
      ],
    },
  );
  await page.setViewportSize({ width: 900, height: 900 });
  await open(page, doc, { width: 900 });
  const labels = block(page, "lines").locator(LABEL);
  await expect(labels).toHaveCount(6);
  const group = page.getByRole("combobox", { name: "Group" });
  await group.selectOption("near");
  await expect(labels).toHaveCount(2);
  await group.selectOption("far");
  await expect(labels).toHaveCount(4);
  expect(await overlaps(page, "lines")).toEqual([]);
});

// Recharts registers a reference line again on every new render of it: a line that rendered on each change of a scale
// loops, and the chart gives way to the render-error fallback. The sample chart with lines and notes did.
for (const dataLabels of [true, false]) {
  test(`the sample chart with lines and notes is drawn, value labels ${dataLabels ? "on" : "off"}`, async ({
    page,
  }) => {
    const sample = JSON.parse(JSON.stringify(m3Charts), (_, value) =>
      value?.id === "marked" ? { ...value, props: { ...value.props, dataLabels } } : value,
    ) as object;
    await open(page, sample);
    await expect(block(page, "marked").locator("text.recharts-label")).toHaveText([
      "Goal",
      "Price change",
    ]);
    if (dataLabels) await expect(block(page, "marked").locator(LABEL).first()).toBeVisible();
    else await expect(block(page, "marked").locator(LABEL)).toHaveCount(0);
  });
}
