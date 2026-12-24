// M8: the points of a chart read by keyboard (design v1/m8.md 3.8): one tab stop per chart without operable marks,
// its keys, the text it reads and shows, and where it is not. Units and texts per chart type are unit tests
// (packages/react/test/chart-trace-units.test.ts).
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { e2eUrl } from "../fixtures/samples.ts";

const DOC_PATH = "/e2e-fixtures/chart-trace.json";
const ROOT = "[data-distill-root]";
const TRACE = "[data-distill-chart-trace]";
const TEXT = "[data-distill-chart-trace-text]";
const block = (id: string) => `[data-distill-block="${id}"]`;

type E2eWindow = Window & {
  __distillParent: { setBlockClick(on: boolean): void; startPresenting(): void };
};

const MONTHS = Array.from({ length: 24 }, (_, i) => `M${i + 1}`);
const STATIONS = Array.from({ length: 30 }, (_, i) => `S${i + 1}`);
const LINES = ["North", "South"];

const datasets = {
  months: {
    type: "inline",
    columns: [
      { key: "m", label: "Month", type: "string" },
      { key: "sales", label: "Sales", type: "number" },
      { key: "cost", label: "Cost", type: "number" },
    ],
    rows: MONTHS.map((m, i) => ({ m, sales: 100 + i, cost: 50 + i })),
  },
  cells: {
    type: "inline",
    columns: [
      { key: "x", label: "Station", type: "string" },
      { key: "y", label: "Line", type: "string" },
      { key: "v", label: "Count", type: "number" },
    ],
    rows: LINES.flatMap((y) => STATIONS.map((x, i) => ({ x, y, v: i }))),
  },
};
const bar = {
  id: "bar",
  type: "chart",
  title: "Sales and cost",
  dataset: "months",
  props: { chartType: "bar", x: "m", series: [{ field: "sales" }, { field: "cost" }] },
};
const line = { ...bar, id: "line", title: "Trend", props: { ...bar.props, chartType: "line" } };
const heat = {
  id: "heat",
  type: "chart",
  title: "Traffic",
  dataset: "cells",
  props: { chartType: "heatmap", x: "x", y: "y", series: [{ field: "v" }] },
};
const documentOf = (children: object[]) => ({
  version: "1",
  meta: { title: "Trace", locale: "en-US", timezone: "UTC" },
  datasets,
  root: { id: "root", type: "grid", children },
});

async function open(page: Page, body: object, options: Record<string, string | number> = {}) {
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: body }));
  await page.goto(
    `${e2eUrl("clean/pie-chart", { width: 1000, ...options })}` +
      `&docUrl=${encodeURIComponent(DOC_PATH)}`,
  );
  await expect(page.locator(ROOT).first()).toHaveAttribute("data-distill-ready", "true", {
    timeout: 30_000,
  });
}

const trace = (page: Page, id: string) => page.locator(`${block(id)} ${TRACE}`);
const reads = (page: Page, id: string, text: string) =>
  expect(trace(page, id)).toHaveAttribute("aria-valuetext", text);
const focusOf = (page: Page) =>
  page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? null);

/** The names of the next `count` tab stops. */
async function tabStops(page: Page, count: number) {
  const names: (string | null)[] = [];
  for (let i = 0; i < count; i++) {
    await page.keyboard.press("Tab");
    names.push(await focusOf(page));
  }
  return names;
}

/** Focus the trace as Tab would (the legend buttons come before it), once the chart has drawn it. */
async function toTrace(page: Page, id: string) {
  await expect(trace(page, id)).toBeAttached();
  await trace(page, id).focus();
}

test("one tab stop per chart, and the keys move point by point", async ({ page }) => {
  await open(page, documentOf([bar, line]));
  await expect(page.locator(TRACE)).toHaveCount(2);
  // one stop after the legend of each chart, and nothing else in it
  const stops = ["Toggle Sales", "Toggle Cost"];
  expect(await tabStops(page, 6)).toEqual([...stops, "Sales and cost", ...stops, "Trend"]);
  await trace(page, "bar").focus();
  await reads(page, "bar", "M1, Sales 100, Cost 50");
  for (const [key, month] of [
    ["ArrowRight", 2],
    ["ArrowUp", 3],
    ["ArrowDown", 2],
    ["ArrowLeft", 1],
    ["PageUp", 3],
    ["PageDown", 1],
    ["End", 24],
    ["ArrowRight", 24],
    ["Home", 1],
  ] as const) {
    await page.keyboard.press(key);
    await reads(page, "bar", `M${month}, Sales ${99 + month}, Cost ${49 + month}`);
  }
});

test("while focused, the plot has the focus ring and the text over it", async ({ page }) => {
  await open(page, documentOf([bar]));
  const ring = page.locator(`${TRACE} + span`);
  const text = page.locator(TEXT);
  await expect(ring).toBeHidden();
  await expect(text).toHaveCount(0);
  await expect(trace(page, "bar")).toBeAttached();
  await tabStops(page, 3);
  await expect(ring).toBeVisible();
  await expect(ring).toHaveCSS("outline-style", "solid");
  await expect(text).toHaveText("M1, Sales 100, Cost 50");
  const plot = page.locator(`${block("bar")} [data-distill-chart-plot]`);
  const [plotBox, textBox] = [await plot.boundingBox(), await text.boundingBox()];
  expect(textBox!.y).toBeCloseTo(plotBox!.y, 0);

  // the pointer takes over: its tooltip is shown instead, until the position changes
  await plot.hover();
  await expect(text).toHaveCount(0);
  await expect(page.locator(".recharts-tooltip-wrapper")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(text).toHaveText("M2, Sales 101, Cost 51");
  await page.keyboard.press("Tab");
  await expect(text).toHaveCount(0);
});

test("tracing draws nothing anew and leaves the chart settled", async ({ page }) => {
  await open(page, documentOf([bar]));
  await expect(page.locator(`${block("bar")} [data-distill-settled="success"]`)).toBeAttached();
  await page.evaluate(() => {
    const w = window as unknown as { __mutations: number };
    w.__mutations = 0;
    const chart = document.querySelector("[data-distill-chart]")!;
    const plot = chart.querySelector("[data-distill-chart-plot]")!;
    new MutationObserver((list) => (w.__mutations += list.length)).observe(plot, {
      subtree: true,
      childList: true,
      attributes: true,
    });
    new MutationObserver(() => (w.__mutations += 1)).observe(chart, {
      attributeFilter: ["data-distill-settled"],
    });
  });
  await toTrace(page, "bar");
  for (const key of ["ArrowRight", "End", "Home"]) await page.keyboard.press(key);
  expect(
    await page.evaluate(() => (window as unknown as { __mutations: number }).__mutations),
  ).toBe(0);
});

test("on a right-to-left page Right is still the next point", async ({ page }) => {
  await open(page, documentOf([bar]), { dir: "rtl" });
  await toTrace(page, "bar");
  await page.keyboard.press("ArrowRight");
  await reads(page, "bar", "M2, Sales 101, Cost 51");
});

test("not on a chart with operable marks; it comes and goes with onBlockClick", async ({
  page,
}) => {
  await open(page, documentOf([bar]));
  await expect(trace(page, "bar")).toHaveCount(1);
  const plot = await page.locator("[data-distill-chart-plot]").elementHandle();
  const marks = await page.locator("[data-distill-chart-plot] svg").first().elementHandle();
  const set = (on: boolean) =>
    page.evaluate(
      (value) => (window as unknown as E2eWindow).__distillParent.setBlockClick(value),
      on,
    );
  await set(true);
  await expect(trace(page, "bar")).toHaveCount(0);
  await set(false);
  await expect(trace(page, "bar")).toHaveCount(1);
  // the same figure and drawing: the adapter was not mounted anew
  expect(await plot!.evaluate((el) => el.isConnected)).toBe(true);
  expect(await marks!.evaluate((el) => el.isConnected)).toBe(true);
});

test("a given adapter keeps it with onBlockClick", async ({ page }) => {
  await open(page, documentOf([bar]), { fakeAdapter: "svg", blockClick: 1 });
  await expect(page.locator("svg[data-fake-adapter]")).toBeAttached();
  await toTrace(page, "bar");
  await expect(page.locator(TEXT)).toHaveText("M1, Sales 100, Cost 50");
});

for (const [name, rowLabels] of [
  [
    "long Latin",
    ["Wholesale and international accounts", "Retail stores in the metropolitan area"],
  ],
  [
    "long Japanese",
    ["首都圏の直営店舗と提携している販売店の合計", "海外の卸売先と法人向けの直接販売の合計"],
  ],
  ["short", ["N", "S"]],
] as const) {
  for (const width of [320, 375]) {
    test(`a heatmap that scrolls shows the traced cell: ${name} row labels at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      const rows = rowLabels.flatMap((y) => STATIONS.map((x, i) => ({ x, y, v: i })));
      const doc = {
        ...documentOf([heat]),
        datasets: { cells: { ...datasets.cells, rows } },
      };
      await open(page, doc, { width });
      const scroller = page.locator("[data-distill-chart-scroller]");
      await toTrace(page, "heat");
      // cells are drawn row by row, so the first row's cell of a column has the column's index
      for (const [key, times, column] of [
        ["Home", 1, 0],
        ["ArrowRight", 15, 15],
        ["End", 1, 59],
        ["ArrowLeft", 30, 29],
      ] as const) {
        for (let i = 0; i < times; i++) await page.keyboard.press(key);
        // the units go row by row: unit 59 is the last column of the second row, unit 29 of the first
        const row = column === 59 ? 1 : 0;
        const at = column % STATIONS.length;
        await reads(page, "heat", `Station: S${at + 1}, Line: ${rowLabels[row]}, Count: ${at}`);
        await expect
          .poll(() =>
            scroller.evaluate((el, index) => {
              const cell = el.querySelectorAll("[data-distill-heatmap-cell]")[index]!;
              const [box, seen] = [el.getBoundingClientRect(), cell.getBoundingClientRect()];
              return [Math.min(0, seen.left - box.left), Math.max(0, seen.right - box.right)];
            }, column),
          )
          .toEqual([0, 0]);
      }
      // the scroller is a tab stop of its own, as before, just before the trace
      await page.keyboard.press("Shift+Tab");
      await expect(scroller).toBeFocused();
    });
  }
}

test("repeat copies each have their own stop, in order", async ({ page }) => {
  const shops = {
    type: "inline",
    columns: [
      { key: "shop", label: "Shop", type: "string" },
      { key: "m", label: "Month", type: "string" },
      { key: "sales", label: "Sales", type: "number" },
    ],
    rows: ["North", "South"].flatMap((shop) => ["M1", "M2"].map((m, i) => ({ shop, m, sales: i }))),
  };
  const template = {
    id: "c",
    type: "chart",
    title: "Shop",
    props: { chartType: "bar", x: "m", series: [{ field: "sales" }] },
  };
  const doc = {
    ...documentOf([]),
    datasets: { shops },
    root: {
      id: "root",
      type: "grid",
      children: [
        { id: "r", type: "repeat", dataset: "shops", props: { by: "shop", columns: 1, template } },
      ],
    },
  };
  await open(page, doc);
  await expect(page.locator(TRACE)).toHaveCount(2);
  const focusedBlock = () =>
    page.evaluate(() =>
      document.activeElement
        ?.closest("[data-distill-chart]")
        ?.closest("[data-distill-block]")
        ?.getAttribute("data-distill-block"),
    );
  const stops: unknown[] = [];
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press("Tab");
    stops.push(await focusedBlock());
  }
  expect(stops).toEqual(
    await page
      .locator("[data-distill-chart]")
      .evaluateAll((charts) =>
        charts.map((c) => c.closest("[data-distill-block]")!.getAttribute("data-distill-block")),
      ),
  );
  expect(new Set(stops).size).toBe(2);
});

test("while presenting, the trace keeps its keys and the other keys still act", async ({
  page,
}) => {
  const doc = {
    ...documentOf([]),
    root: {
      id: "root",
      type: "grid",
      children: [
        { id: "s1", type: "section", title: "One", children: [bar] },
        { id: "s2", type: "section", title: "Two", children: [line] },
      ],
    },
  };
  await open(page, doc, { mode: "slides", scenario: "controlled" });
  const slide = (index: number) =>
    expect(page.locator(`[data-distill-slide-box] [data-distill-slide="${index}"]`)).toBeAttached();
  const stage = page.locator("[data-distill-slide-box]");
  const current = () =>
    page.evaluate(() =>
      document
        .querySelector("[data-distill-slide-box] [data-distill-slide]")!
        .getAttribute("data-distill-slide"),
    );
  await page.evaluate(() => (window as unknown as E2eWindow).__distillParent.startPresenting());
  await expect(page.locator("[data-distill-presenting]")).toBeAttached();
  // from the cover to the slide with the first chart
  await stage.focus();
  while ((await stage.locator(block("bar")).count()) === 0) await page.keyboard.press("ArrowRight");
  await expect(stage.locator(TRACE)).toBeAttached();
  const at = Number(await current());
  const input = stage.locator(TRACE);
  await input.focus();
  for (const key of ["ArrowRight", "PageUp", "End", "Home", "ArrowRight"]) {
    await page.keyboard.press(key);
    await slide(at);
  }
  await expect(input).toHaveAttribute("aria-valuetext", "M2, Sales 101, Cost 51");
  // Space still turns the page
  await page.keyboard.press("Space");
  await slide(at + 1);
  // away from the input the arrows turn pages again
  await stage.focus();
  await page.keyboard.press("ArrowLeft");
  await slide(at);
});

for (const [mode, target] of [
  ["dashboard", "print"],
  ["report", "print"],
  ["slides", "print"],
] as const) {
  test(`nothing of it in print: ${mode}`, async ({ page }) => {
    await open(page, documentOf([bar]), { mode, target });
    await expect(page.locator("[data-distill-chart-plot]").first()).toBeAttached();
    await expect(page.locator(TRACE)).toHaveCount(0);
  });
}

test("the screen page printed as it is shows nothing of it", async ({ page }) => {
  await open(page, documentOf([bar]));
  await toTrace(page, "bar");
  await expect(page.locator(TEXT)).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(TEXT)).toBeHidden();
  await expect(page.locator(TRACE)).toBeHidden();
  await expect(page.locator(`${TRACE} + span`)).toBeHidden();
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`axe with a trace focused, ${colorScheme}`, async ({ page }) => {
    await open(page, documentOf([bar, heat]), { colorScheme });
    await toTrace(page, "bar");
    await expect(page.locator(TEXT)).toBeVisible();
    const result = await new AxeBuilder({ page })
      .include(ROOT)
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(result.violations).toEqual([]);
  });
}
