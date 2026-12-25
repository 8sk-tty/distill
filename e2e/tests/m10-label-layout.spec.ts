// M10: the layout of a chart's texts in the browser (label-layout.ts, label-placement.ts).
//   - the places computed for bar and pie labels against what Recharts draws: a copy of its layout must not drift
//   - which labels survive fixed collisions; a chart without one keeps them all
//   - a reference line's text changes sides only inside the plot
//   - reference lines with annotations never make a chart render without end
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
    {
      name: "two axes",
      chart: chart("bars", "bar", ["a", "b"], {
        series: [{ field: "a" }, { field: "b", axis: "secondary" }],
      }),
      rows: rows(3, (i) => ({ a: 5 + i, b: 7000 + i * 900 })),
    },
    {
      name: "an axis clipped by min and max",
      chart: chart("bars", "bar", ["a", "b"], { axes: { primary: { min: 20, max: 50 } } }),
      rows: rows(3, (i) => ({ a: [30, 80, 45][i]!, b: [40, 35, 25][i]! })),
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
          value: Number(e.textContent!.replaceAll(",", "")),
        })),
        // a bar past the axis' max is cut at the plot's top
        plotTop: root.querySelector<SVGGraphicsElement>(".recharts-cartesian-grid")!.getBBox().y,
        bars: [...root.querySelectorAll<SVGGraphicsElement>(".recharts-bar-rectangle path")].map(
          (e) => {
            const { x, y, width, height } = e.getBBox();
            return { x: x + width / 2, top: y, bottom: y + height };
          },
        ),
      }));
      expect(found.bars).toHaveLength(marks);
      found.labels.forEach((label, i) => {
        // a negative bar's label goes under its end, or inside the bar where the plot has no room under it
        const off = found.bars
          .filter((bar) => Math.abs(label.x - bar.x) <= 0.5)
          .flatMap((bar) =>
            stacked
              ? [(bar.top + bar.bottom) / 2 + 4]
              : label.value < 0
                ? [bar.bottom + 12, bar.bottom - 4]
                : [Math.max(bar.top, found.plotTop) - 4],
          )
          .map((baseline) => Math.abs(label.y - baseline));
        expect(Math.min(...off), `place of label ${i}`).toBeLessThanOrEqual(0.5);
      });
    });
  }
});

// The sector's path is what Recharts drew; the label stands 6px outside its rim, at the middle of its angle.
test("pie labels stand by the sectors Recharts draws", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 900 });
  const doc = document_([chart("pie", "pie", ["a"])], {
    pie: rows(4, (i) => ({ a: [40, 30, 20, 10][i]! })),
  });
  await open(page, doc, { width: 900 });
  await expect(block(page, "pie").locator(LABEL)).toHaveCount(4);
  const off = await block(page, "pie").evaluate((root) => {
    const labels = [...root.querySelectorAll("[data-distill-data-label]")];
    return [...root.querySelectorAll(".recharts-sector")].map((sector, i) => {
      // M start A r,r,0,large,sweep, end L centre Z
      const n = sector
        .getAttribute("d")!
        .match(/-?[\d.]+(e-?\d+)?/g)!
        .map(Number);
      const [x1, y1, r, , , large, , x2, y2, cx, cy] = n as number[];
      const unit = (x: number, y: number) => [(x - cx!) / r!, (y - cy!) / r!];
      const [ax, ay] = unit(x1!, y1!);
      const [bx, by] = unit(x2!, y2!);
      const flip = large === 1 ? -1 : 1;
      const [mx, my] = [(ax! + bx!) * flip, (ay! + by!) * flip];
      const length = Math.hypot(mx, my);
      const x = cx! + ((r! + 6) * mx) / length;
      const y = cy! + ((r! + 6) * my) / length + 4 + (4 * my) / length;
      const label = labels[i]!;
      return Math.max(
        Math.abs(Number(label.getAttribute("x")) - x),
        Math.abs(Number(label.getAttribute("y")) - y),
      );
    });
  });
  expect(off).toHaveLength(4);
  for (const distance of off) expect(distance).toBeLessThanOrEqual(0.5);
});

const notes = (page: Page, id: string) =>
  block(page, id).locator("[data-distill-chart-annotation] text");
const lineTexts = (page: Page, id: string) => block(page, id).locator("text.recharts-label");
const written = (page: Page, id: string) => block(page, id).locator(LABEL);

// Which values survive, to the letter: a test that only looks for overlaps passes on a chart that writes nothing.
test.describe("the surviving labels", () => {
  const near = rows(4, (i) => ({ a: 1000 + i * 100, b: 1005 + i * 100, c: 100 + i }));
  const CASES = [
    {
      name: "of two nearly equal lines, the first series keeps its labels",
      chart: chart("c", "line", ["a", "b"]),
      rows: near,
      labels: ["1,000", "1,100", "1,200", "1,300"],
    },
    {
      name: "the order of the series decides, not the size of the value",
      chart: chart("c", "line", ["b", "a"]),
      rows: near,
      labels: ["1,005", "1,105", "1,205", "1,305"],
    },
    {
      name: "a chart without collisions keeps every label",
      chart: chart("c", "line", ["a", "c"], {
        annotations: [{ x: "M2", text: "Campaign" }],
        referenceLines: [{ axis: "primary", value: 600, label: "Goal" }],
      }),
      rows: near,
      labels: ["1,000", "1,100", "1,200", "1,300", "100", "101", "102", "103"],
      notes: ["Campaign"],
      lines: ["Goal"],
    },
  ];
  for (const c of CASES) {
    test(c.name, async ({ page }) => {
      await page.setViewportSize({ width: 900, height: 900 });
      await open(page, document_([c.chart], { c: c.rows }), { width: 900 });
      await expect(written(page, "c")).toHaveText(c.labels);
      await expect(notes(page, "c")).toHaveText(c.notes ?? []);
      await expect(lineTexts(page, "c")).toHaveText(c.lines ?? []);
    });
  }

  test("of small pie slices side by side, the one drawn first keeps its label", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 900, height: 900 });
    const doc = document_([chart("c", "pie", ["a"])], {
      c: rows(8, (i) => ({ a: [80, 2.6, 2.7, 2.8, 2.9, 3, 3.1, 2.9][i]! })),
    });
    await open(page, doc, { width: 900 });
    // the two 2.9 slices lose to the slice drawn before them
    await expect(written(page, "c")).toHaveText(["80", "2.6", "2.7", "2.8", "3", "3.1"]);
    expect(await overlaps(page, "c")).toEqual([]);
  });
});

test("a reference line's text does not change sides onto another one's", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 900 });
  const marked = chart("c", "line", ["a"], {
    dataLabels: false,
    axes: { primary: { min: 0, max: 100 } },
    // the annotation hangs on the lower line's text; the other side of that line is where the upper one's is
    annotations: [{ x: "M1", series: "a", text: "Campaign started" }],
    referenceLines: [
      { axis: "primary", value: 52, label: "Upper" },
      { axis: "primary", value: 40, label: "Lower" },
    ],
  });
  await open(page, document_([marked], { c: rows(3, (i) => ({ a: 30 + i * 30 })) }), {
    width: 900,
  });
  await expect(lineTexts(page, "c")).toHaveText(["Upper", "Lower"]);
  await expect(notes(page, "c")).toHaveText(["Campaign started"]);
  // the authored texts that stay on each other are the annotation and its line's, never the two lines'
  expect(await overlaps(page, "c")).toEqual(["Campaign started / Lower"]);
});

// Recharts writes nothing for what an axis `min` / `max` clips away or for a row without a bar, so nothing may hold a
// place for it.
test.describe("no place is held for a label that is not drawn", () => {
  test("a clipped scatter point does not cost a visible one its label", async ({ page }) => {
    const doc = document_([chart("c", "scatter", ["a"], { axes: { primary: { max: 100 } } })], {
      c: [
        { x: 5, a: 500 },
        { x: 5, a: 100 },
      ],
    });
    await open(page, doc);
    await expect(written(page, "c")).toHaveText(["100"]);
  });

  test("a bubble centred above the max that reaches into the plot is labelled", async ({
    page,
  }) => {
    const doc = document_(
      [chart("c", "scatter", ["a"], { size: "s", axes: { primary: { max: 100 } } })],
      {
        c: [
          { x: 2, a: 104, s: 100 },
          { x: 5, a: 50, s: 1 },
          { x: 8, a: 130, s: 1 },
        ],
      },
    );
    await open(page, doc);
    await expect(written(page, "c")).toHaveText(["104", "50"]);
  });

  test("a waterfall row without a value shows no cumulative value", async ({ page }) => {
    const doc = document_(
      [
        chart("c", "waterfall", ["a"], {
          cumulative: "c",
          annotations: [{ x: "P", series: "a", text: "Start" }],
        }),
      ],
      {
        c: [
          { x: "P", a: 50, c: 50 },
          { x: "Q", a: null as unknown as number, c: 50 },
          { x: "P", a: 30, c: 80 },
        ],
      },
    );
    await open(page, doc);
    const cumulative = block(page, "c").locator("[data-distill-waterfall-cumulative]");
    await expect(cumulative).toHaveText(["50", "80"]);
    await expect(notes(page, "c")).toHaveText(["Start"]);
  });
});

// The other side of a reference line is used only inside the plot: at an end of an axis it would leave the chart or
// land on the axis' texts.
test.describe("a reference line's text at the ends of an axis", () => {
  const data = rows(3, (i) => ({ a: 40 + i * 30 }));
  const CASES = [
    {
      name: "a horizontal line at the top of the domain",
      type: "bar",
      line: { axis: "primary", value: 100, label: "Ceiling for the whole of the fiscal year" },
      note: { x: "M1", text: "Campaign started" },
      // the other side is above the chart: the two authored texts stay on each other
      meet: true,
    },
    {
      name: "a horizontal line at the bottom of the domain",
      type: "bar",
      line: { axis: "primary", value: 0, label: "Floor" },
      note: { x: "M1", text: "Campaign started" },
    },
    {
      name: "a vertical line at the first category",
      type: "line",
      line: { axis: "x", value: "M1", label: "Go" },
      note: { x: "M1", text: "Campaign started" },
      // the other side is over the y axis' texts
      meet: true,
    },
    {
      name: "a vertical line at the last category",
      type: "bar",
      line: { axis: "x", value: "M3", label: "End" },
      note: { x: "M3", text: "Campaign started" },
    },
  ];
  for (const c of CASES) {
    test(c.name, async ({ page }) => {
      await page.setViewportSize({ width: 900, height: 900 });
      // no value labels: the annotation then hangs inside the plot, where the line's text is
      const marked = chart("c", c.type, ["a"], {
        dataLabels: false,
        axes: { primary: { min: 0, max: 100 } },
        annotations: [c.note],
        referenceLines: [c.line],
      });
      await open(page, document_([marked], { c: data }), { width: 900 });
      await expect(lineTexts(page, "c")).toHaveText([c.line.label]);
      await expect(notes(page, "c")).toHaveText([c.note.text]);
      const found = await block(page, "c").evaluate((root) => {
        const box = (e: Element) => e.getBoundingClientRect();
        const text = box(root.querySelector("text.recharts-label")!);
        const chart = box(root.querySelector("svg.recharts-surface")!);
        const plot = box(root.querySelector(".recharts-cartesian-grid")!);
        const ticks = [...root.querySelectorAll("text.recharts-cartesian-axis-tick-value")];
        const axes = ticks
          .filter((e) => {
            const b = box(e);
            return (
              b.left < text.right &&
              text.left < b.right &&
              b.top < text.bottom &&
              text.top < b.bottom
            );
          })
          .map((e) => e.textContent);
        return {
          ticks: ticks.length,
          axes,
          left: text.left - plot.left,
          right: plot.right - text.right,
          top: text.top - chart.top,
          bottom: chart.bottom - text.bottom,
        };
      });
      // both axes: at least the three categories and two values
      expect(found.ticks).toBeGreaterThanOrEqual(5);
      expect(found.axes).toEqual([]);
      expect((await overlaps(page, "c")).length).toBe(c.meet ? 1 : 0);
      for (const room of [found.left, found.right, found.top, found.bottom])
        expect(room).toBeGreaterThanOrEqual(-0.5);
    });
  }
});

// Recharts registers a reference line again on every new render of it (the loop the sample chart below had): every
// chart type that can hold a line together with an annotation.
test.describe("lines with annotations on every chart type", () => {
  const marks = {
    annotations: [{ x: "M2", text: "Campaign" }],
    referenceLines: [{ axis: "primary", value: 45, label: "Goal" }],
  };
  const both = { series: [{ field: "a" }, { field: "b" }] };
  const data = rows(4, (i) => ({ a: 40 + i, b: 41 + i, n: i }));
  for (const dataLabels of [true, false]) {
    for (const [route, options] of [
      ["screen", { width: 900 }],
      ["print", { width: 900, target: "print" }],
    ] as const) {
      test(`${route}, value labels ${dataLabels ? "on" : "off"}`, async ({ page }) => {
        const errors: string[] = [];
        page.on("console", (m) => void (m.type() === "error" && errors.push(m.text())));
        page.on("pageerror", (e) => void errors.push(e.message));
        const add = { ...marks, dataLabels };
        const charts = [
          chart("bar", "bar", ["a", "b"], add),
          chart("line", "line", ["a", "b"], add),
          chart("area", "area", ["a", "b"], add),
          chart("combo", "bar", [], {
            ...add,
            series: [both.series[0], { field: "b", type: "line" }],
          }),
          chart("scatter", "scatter", ["a", "b"], {
            ...add,
            x: "n",
            annotations: [{ x: 1, text: "Campaign" }],
          }),
          chart("waterfall", "waterfall", ["a"], add),
        ];
        await page.setViewportSize({ width: 900, height: 900 });
        const datasets = Object.fromEntries(charts.map((c) => [c.id, data]));
        await open(page, document_(charts, datasets), options);
        for (const c of charts) {
          await block(page, c.id).scrollIntoViewIfNeeded();
          await expect(lineTexts(page, c.id)).toHaveText(["Goal"]);
          await expect(notes(page, c.id)).toHaveText(["Campaign"]);
        }
        await expect(page.locator(READY).first()).toHaveAttribute("data-distill-errors", "0");
        expect(errors).toEqual([]);
      });
    }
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
