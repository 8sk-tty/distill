// M4 chart types on the real components (samples/clean/m4-charts.json, docs/design/v1/m4.md 3.9): what is only
// visible in a browser. The heatmap: cell sizes and labels, the empty cell, the horizontal scroll of the figure frame,
// text contrast in both colour schemes; waterfall steps and labels, funnel stages, scatter bubbles and the legend;
// tooltips and axe. The numbers each type draws are unit tests (chart-*.test.ts).
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  CHART_URL,
  serveChart,
  serveWideHeatmap,
  WIDE_COLUMNS,
  WIDE_HEATMAP_URL,
  WIDE_ROWS,
} from "../fixtures/m4-chart-types.ts";
import { e2eUrl } from "../fixtures/samples.ts";

const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const ROOT = "[data-distill-root]";
const CELL = "[data-distill-heatmap-cell]";
const block = (id: string) => `[data-distill-block="${id}"]`;

async function settled(page: Page, id: string): Promise<Locator> {
  await expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true", {
    timeout: 30_000,
  });
  const chart = page.locator(`${block(id)} [data-distill-chart]`);
  await expect(chart).toHaveAttribute("data-distill-settled", "success", { timeout: 30_000 });
  return page.locator(block(id));
}

async function openSample(page: Page, id: string, extra: { target?: "print" } = {}) {
  await page.goto(e2eUrl("clean/m4-charts", { width: 1280, ...extra }));
  return settled(page, id);
}

async function openWide(page: Page, width: number, extra = "") {
  await serveWideHeatmap(page);
  await page.goto(
    `${e2eUrl("wide", { width })}&docUrl=${encodeURIComponent(WIDE_HEATMAP_URL)}${extra}`,
  );
  return settled(page, "wide");
}

async function openOne(page: Page, chart: Parameters<typeof serveChart>[1]) {
  await serveChart(page, chart);
  await page.goto(`${e2eUrl("one", { width: 1280 })}&docUrl=${encodeURIComponent(CHART_URL)}`);
  return settled(page, "one");
}

const waterfallRows = (values: number[]) => ({
  columns: {
    item: ["string", "Item"] as ["string", string],
    change: ["number", "Change"] as ["number", string],
    other: ["number", "Other series"] as ["number", string],
  },
  rows: values.map((change, i) => ({ item: `Step ${i + 1}`, change, other: 1 })),
  props: {
    chartType: "waterfall",
    x: "item",
    series: [{ field: "change" }, { field: "other" }],
  },
});

const cellSizes = (b: Locator) =>
  b.locator(`${CELL} rect:first-child`).evaluateAll((els) =>
    els.map((el) => ({
      width: Number(el.getAttribute("width")),
      height: Number(el.getAttribute("height")),
    })),
  );

test.describe("heatmap", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("one cell per (x, y), values written, the first y on top", async ({ page }) => {
    const b = await openSample(page, "ch-heatmap");
    await expect(b.locator(CELL)).toHaveCount(25);
    await expect(b.locator(`${CELL} text`)).toHaveCount(25);
    const rows = await b.locator(".recharts-yAxis-tick-labels text").allTextContents();
    const tops = await b
      .locator(".recharts-yAxis-tick-labels text")
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().y));
    expect(rows).toHaveLength(5);
    expect(tops).toEqual([...tops].sort((a, z) => a - z));
    // cells tile the plot: neighbours do not overlap
    const boxes = await b.locator(`${CELL} rect:first-child`).evaluateAll((els) =>
      els.map((el) => ({
        x: Number(el.getAttribute("x")),
        y: Number(el.getAttribute("y")),
        width: Number(el.getAttribute("width")),
        height: Number(el.getAttribute("height")),
      })),
    );
    const xs = [...new Set(boxes.map((c) => c.x))].sort((a, z) => a - z);
    expect(xs).toHaveLength(5);
    expect(xs[1]! - xs[0]!).toBeCloseTo(boxes[0]!.width, 0);
  });

  test("print: the same cells, at the placement width, with no scroll container", async ({
    page,
  }) => {
    const b = await openSample(page, "ch-heatmap", { target: "print" });
    await expect(b.locator(CELL)).toHaveCount(25);
    await expect(b.locator("[data-distill-chart-scroller]")).toHaveCount(0);
  });

  test("an empty cell is hatched and its tooltip says so", async ({ page }) => {
    const b = await openWide(page, 1280);
    await expect(b.locator(CELL)).toHaveCount(WIDE_COLUMNS * WIDE_ROWS.length);
    const empty = b.locator(CELL).filter({ has: page.locator('rect[fill^="url(#ds-hatch"]') });
    await expect(empty).toHaveCount(1);
    await expect(empty.locator("text")).toHaveCount(0);
    await empty.hover();
    await expect(b.locator(".recharts-tooltip-wrapper")).toContainText("Visits: No value");
  });

  test("the second series is not drawn or named", async ({ page }) => {
    const b = await openWide(page, 1280);
    await expect(b).not.toContainText("Other series");
  });

  for (const width of [390, 768]) {
    test(`at ${width}px the frame scrolls, cells stay >= 24px, axe passes`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const b = await openWide(page, width);
      const scroller = b.locator("[data-distill-chart-scroller]");
      const overflow = await scroller.evaluate((el) => el.scrollWidth - el.clientWidth);
      if (width === 390) expect(overflow).toBeGreaterThan(0);
      for (const cell of await cellSizes(b)) expect(cell.width).toBeGreaterThanOrEqual(24);
      if (overflow > 0) await expect(scroller).toHaveAttribute("tabindex", "0");
      const results = await new AxeBuilder({ page }).include(ROOT).withTags(AXE_TAGS).analyze();
      expect(results.violations).toEqual([]);
    });
  }

  for (const colorScheme of ["light", "dark"] as const) {
    test(`cell text contrasts with its cell (${colorScheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      const b = await openWide(page, 1280);
      // Paint each colour into a canvas to get sRGB whatever notation the theme uses.
      const ratios = await b.locator(CELL).evaluateAll((cells) => {
        const ctx = document.createElement("canvas").getContext("2d")!;
        const paint = (layers: [string, number][]) => {
          for (const [color, alpha] of layers) {
            ctx.globalAlpha = alpha;
            ctx.fillStyle = color;
            ctx.fillRect(0, 0, 1, 1);
          }
          return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3);
        };
        const luminance = (rgb: number[]) =>
          rgb
            .map((c) => c / 255)
            .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
            .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i]!, 0);
        return cells.flatMap((cell) => {
          const text = cell.querySelector("text");
          if (!text) return [];
          const [under, over] = [...cell.querySelectorAll("rect")];
          const style = (el: Element) => getComputedStyle(el);
          const back = paint([
            [style(under!).fill, 1],
            [style(over!).fill, Number(style(over!).fillOpacity)],
          ]);
          const front = paint([[style(text).fill, 1]]);
          const [a, z] = [luminance(front), luminance(back)].sort((m, n) => n - m);
          return [(a! + 0.05) / (z! + 0.05)];
        });
      });
      expect(ratios.length).toBeGreaterThan(0);
      expect(Math.min(...ratios)).toBeGreaterThanOrEqual(4.5);
    });
  }
});

test.describe("waterfall", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("steps across zero stand between the running totals", async ({ page }) => {
    const b = await openOne(page, waterfallRows([200, -500, 100]));
    const [up, down, back] = await b
      .locator("[data-distill-waterfall-step] rect")
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
    // 0 to 200, then 200 to -300, then -300 to -200
    expect(Math.abs(down!.top - up!.top)).toBeLessThan(1);
    expect(down!.height / up!.height).toBeCloseTo(2.5, 1);
    expect(Math.abs(back!.bottom - down!.bottom)).toBeLessThan(1);
    expect(back!.height / up!.height).toBeCloseTo(0.5, 1);
  });

  test("a long increment is written when its slot has room; a second series is not drawn", async ({
    page,
  }) => {
    const b = await openOne(page, waterfallRows([1_250_000_000, -310_000_000]));
    await expect(b).toContainText("+1,250,000,000");
    await expect(b).toContainText("-310,000,000");
    await expect(b.locator("[data-distill-waterfall-step]")).toHaveCount(2);
    await expect(b.locator(".recharts-legend-wrapper, [data-distill-legend]")).toHaveCount(0);
    expect(await b.innerHTML()).not.toContain("Other series");
  });

  for (const target of [undefined, "print"] as const) {
    test(`steps float on the running total (${target ?? "screen"})`, async ({ page }) => {
      const b = await openSample(page, "ch-waterfall", target ? { target } : {});
      const steps = b.locator("[data-distill-waterfall-step]");
      await expect(steps).toHaveCount(6);
      const boxes = await steps.locator("rect").evaluateAll((els) =>
        els.map((el) => {
          const r = el.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom };
        }),
      );
      const [start, added, , churn] = boxes;
      // "New" stands on top of "Start"; "Churn" hangs down from "Upsell".
      expect(Math.abs(added!.bottom - start!.top)).toBeLessThan(1);
      expect(churn!.top).toBeLessThan(start!.top);
      await expect(b).toContainText("+320");
      await expect(b).toContainText("-210");
      await expect(b.locator("[data-distill-waterfall-cumulative]")).toHaveCount(6);
      await expect(b.locator(".recharts-legend-wrapper")).toHaveCount(0);
    });
  }

  test("tooltip and axe", async ({ page }) => {
    const b = await openSample(page, "ch-waterfall");
    await b.locator("[data-distill-waterfall-step] rect").nth(1).hover();
    await expect(b.locator(".recharts-tooltip-wrapper")).toContainText("Change: +320");
    await expect(b.locator(".recharts-tooltip-wrapper")).not.toContainText("base");
    const results = await new AxeBuilder({ page }).include(ROOT).withTags(AXE_TAGS).analyze();
    expect(results.violations).toEqual([]);
  });
});

test.describe("funnel", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("a second series is not drawn", async ({ page }) => {
    const b = await openOne(page, {
      columns: {
        stage: ["string", "Stage"],
        users: ["number", "Users"],
        other: ["number", "Other series"],
      },
      rows: [
        { stage: "Visit", users: 100, other: 7 },
        { stage: "Buy", users: 10, other: 3 },
      ],
      props: {
        chartType: "funnel",
        x: "stage",
        series: [{ field: "users" }, { field: "other" }],
      },
    });
    await expect(b.locator("[data-distill-funnel-stage]")).toHaveCount(2);
    await expect(b.locator(".recharts-legend-wrapper, [data-distill-legend]")).toHaveCount(0);
    expect(await b.innerHTML()).not.toContain("Other series");
  });

  for (const target of [undefined, "print"] as const) {
    test(`stages narrow, with names, values and rates (${target ?? "screen"})`, async ({
      page,
    }) => {
      const b = await openSample(page, "ch-funnel", target ? { target } : {});
      const stages = b.locator("[data-distill-funnel-stage]");
      await expect(stages).toHaveCount(4);
      const widths = await stages
        .locator("path")
        .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width));
      expect(widths).toEqual([...widths].sort((a, z) => z - a));
      await expect(stages.first()).toContainText("10,000");
      await expect(b.locator("[data-distill-funnel-conversion]")).toHaveCount(3);
    });
  }

  test("tooltip and axe", async ({ page }) => {
    const b = await openSample(page, "ch-funnel");
    await b.locator("[data-distill-funnel-stage] path").nth(1).hover();
    await expect(b.locator(".recharts-tooltip-wrapper")).toContainText("4,200");
    const results = await new AxeBuilder({ page }).include(ROOT).withTags(AXE_TAGS).analyze();
    expect(results.violations).toEqual([]);
  });
});

test.describe("scatter and bubble", () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  const SYMBOL = ".recharts-scatter-symbol path";

  for (const target of [undefined, "print"] as const) {
    test(`bubble radius follows the size column (${target ?? "screen"})`, async ({ page }) => {
      const b = await openSample(page, "ch-scatter", target ? { target } : {});
      const widths = await b
        .locator(SYMBOL)
        .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width));
      expect(widths.length).toBeGreaterThan(2);
      // radius 4 to 16 px
      expect(Math.min(...widths)).toBeCloseTo(8, 0);
      expect(Math.max(...widths)).toBeCloseTo(32, 0);
    });
  }

  test("tooltip and axe", async ({ page }) => {
    const b = await openSample(page, "ch-scatter");
    await b.locator(SYMBOL).first().hover({ force: true });
    const tip = b.locator(".recharts-tooltip-wrapper");
    for (const text of ["Price", "Units", "Margin"]) await expect(tip).toContainText(text);
    // pointLabel: the hovered point is named by its `product` value.
    await expect(tip).toContainText(/Product \d+/);
    const results = await new AxeBuilder({ page }).include(ROOT).withTags(AXE_TAGS).analyze();
    expect(results.violations).toEqual([]);
  });

  test("two series: a legend, and a switched-off series settles without its points", async ({
    page,
  }) => {
    const b = await openOne(page, {
      columns: { a: ["number", "A"], b: ["number", "First"], c: ["number", "Second"] },
      rows: [
        { a: 1, b: 2, c: 5 },
        { a: 2, b: 3, c: 4 },
      ],
      props: { chartType: "scatter", x: "a", series: [{ field: "b" }, { field: "c" }] },
    });
    await expect(b.locator(SYMBOL)).toHaveCount(4);
    await b.getByRole("button", { name: "Second" }).click();
    await expect(b.locator(SYMBOL)).toHaveCount(2);
    await settled(page, "one");
  });
});

// Gated by E2E_BASELINES=1 like print.spec.ts; the baselines are darwin-only and committed.
test.describe("screenshots of the new types", () => {
  test.skip(!process.env.E2E_BASELINES, "screenshots run only with E2E_BASELINES=1");
  test.use({ viewport: { width: 1280, height: 900 } });

  for (const id of ["ch-scatter", "ch-heatmap", "ch-funnel", "ch-waterfall"]) {
    for (const target of [undefined, "print"] as const) {
      test(`${id} (${target ?? "screen"})`, async ({ page }) => {
        const b = await openSample(page, id, target ? { target } : {});
        await expect(b).toHaveScreenshot(`${id}-${target ?? "screen"}.png`);
      });
    }
  }
});

/** Boxes of the elements, as the browser laid them out. */
const boxes = (l: Locator) =>
  l.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
const overlap = (a: DOMRect, b: DOMRect) =>
  a.left < b.right - 0.5 &&
  b.left < a.right - 0.5 &&
  a.top < b.bottom - 0.5 &&
  b.top < a.bottom - 0.5;

test.describe("labels stay readable", () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  const running = (extra: Record<string, unknown>) => ({
    columns: {
      item: ["string", "Item"] as ["string", string],
      change: ["number", "Change"] as ["number", string],
      total: ["number", "Running"] as ["number", string],
    },
    rows: [
      { item: "Start", change: 1000, total: 1000 },
      { item: "New", change: 500, total: 1500 },
      { item: "Churn", change: -200, total: 1300 },
    ],
    props: {
      chartType: "waterfall",
      x: "item",
      series: [{ field: "change" }],
      cumulative: "total",
      ...extra,
    },
  });
  const LABEL = "[data-distill-waterfall-value], [data-distill-waterfall-cumulative]";

  test("an annotation sits above the waterfall bar's numbers", async ({ page }) => {
    const b = await openOne(
      page,
      running({ annotations: [{ x: "New", series: "change", text: "Campaign" }] }),
    );
    await expect(b.locator("[data-distill-waterfall-cumulative]")).toHaveCount(3);
    const note = await boxes(b.locator("[data-distill-chart-annotation] :is(circle, text)"));
    const labels = await boxes(b.locator(LABEL));
    const [svg] = await boxes(b.locator("svg.recharts-surface"));
    expect(note).toHaveLength(2);
    expect(labels).toHaveLength(6);
    for (const n of note) {
      expect(n.top).toBeGreaterThanOrEqual(svg!.top);
      for (const l of labels) expect(overlap(n, l)).toBe(false);
    }
  });

  test("the numbers above the tallest bar are not clipped when the axis has a min", async ({
    page,
  }) => {
    const b = await openOne(page, running({ axes: { primary: { min: 0 } } }));
    await expect(b.locator("[data-distill-waterfall-cumulative]")).toHaveCount(3);
    const clipped = await b
      .locator("[data-distill-waterfall-cumulative]")
      .evaluateAll((els) => els.filter((el) => el.closest("[clip-path]")).length);
    expect(clipped).toBe(0);
  });

  for (const [name, items] of [
    ["a null category", ["A", null, "C", "D"]],
    ["a null and a repeated category", ["A", null, "B", "A"]],
  ] as const) {
    test(`waterfall numbers and annotations stand over their bars with ${name}`, async ({
      page,
    }) => {
      const change = [100, 50, -30, 20];
      const b = await openOne(page, {
        columns: { item: ["string", "Item"], change: ["number", "Change"] },
        rows: items.map((item, i) => ({ item, change: change[i]! })),
        props: {
          chartType: "waterfall",
          x: "item",
          series: [{ field: "change" }],
          annotations: [{ x: "C", series: "change", text: "Note" }].map((a) => ({
            ...a,
            x: items[2]!,
          })),
        },
      });
      const bars = await boxes(b.locator("[data-distill-waterfall-step] rect"));
      // A repeated category gives every row its own slot, the null one too; otherwise a null row has none.
      expect(bars.length).toBeGreaterThanOrEqual(3);
      const centres = (all: { left: number; right: number }[]) =>
        all.map((r) => (r.left + r.right) / 2).sort((a, c) => a - c);
      const values = await boxes(b.locator("[data-distill-waterfall-value]"));
      expect(values).toHaveLength(bars.length);
      const want = centres(bars);
      for (const [i, x] of centres(values).entries())
        expect(Math.abs(x - want[i]!)).toBeLessThanOrEqual(1);
      // The annotation is on the third row, which is the last drawn bar but one.
      const [dot] = await boxes(b.locator("[data-distill-chart-annotation] circle"));
      expect(Math.abs((dot!.left + dot!.right) / 2 - want.at(-2)!)).toBeLessThanOrEqual(1);
    });
  }

  const grid = (rowNames: string[], value: (x: number, y: number) => number, columns = 24) => ({
    columns: {
      col: ["string", "Col"] as ["string", string],
      row: ["string", "Row"] as ["string", string],
      v: ["number", "Value"] as ["number", string],
    },
    rows: rowNames.flatMap((row, y) =>
      Array.from({ length: columns }, (_, x) => ({ col: `c${x}`, row, v: value(x, y) })),
    ),
    props: { chartType: "heatmap", x: "col", y: "row", series: [{ field: "v" }] },
  });

  test("a heatmap value wider than its cell is not written", async ({ page }) => {
    const b = await openOne(
      page,
      grid(["Mon", "Tue"], (x) => 1_250_000 + x),
    );
    await expect(b.locator(CELL)).toHaveCount(48);
    const spill = await b.locator(CELL).evaluateAll(
      (cells) =>
        cells.filter((c) => {
          const text = c.querySelector("text");
          const rect = c.querySelector("rect")!.getBoundingClientRect();
          return text !== null && text.getBoundingClientRect().width > rect.width;
        }).length,
    );
    expect(spill).toBe(0);
  });

  test("a heatmap value that fits its cell is written, inside it", async ({ page }) => {
    const b = await openOne(
      page,
      grid(["Mon", "Tue"], (x) => (x % 2 ? 1250 : -4.2), 34),
    );
    await expect(b.locator(CELL)).toHaveCount(68);
    const cells = await b.locator(CELL).evaluateAll((all) =>
      all.map((c) => ({
        cell: c.querySelector("rect")!.getBoundingClientRect().width,
        text: c.querySelector("text")?.getBoundingClientRect().width,
      })),
    );
    expect(cells[0]!.cell).toBeLessThan(38);
    expect(cells.filter((c) => c.text === undefined)).toEqual([]);
    expect(cells.filter((c) => c.text! > c.cell)).toEqual([]);
  });

  for (const width of [1280, 390]) {
    test(`a heatmap with 38 rows grows until each is 24px high (${width})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      // The most rows that fit under the 960 px cap on the drawing height.
      const names = Array.from({ length: 38 }, (_, i) => `Store ${i + 1}`);
      await serveChart(
        page,
        grid(names, (x, y) => x + y),
      );
      await page.goto(`${e2eUrl("one", { width })}&docUrl=${encodeURIComponent(CHART_URL)}`);
      const b = await settled(page, "one");
      const [cell] = await boxes(b.locator(`${CELL} rect:first-child`).first());
      // The drawn rect leaves a gap inside its 24px row.
      expect(cell!.bottom - cell!.top).toBeGreaterThanOrEqual(22);
      const svg = (await b.locator("svg.recharts-surface").boundingBox())!;
      expect(svg.height).toBeGreaterThanOrEqual(38 * 24);
      const scrolled = await b
        .locator("[data-distill-chart-scroller]")
        .evaluateAll((els) => els.filter((el) => el.scrollHeight > el.clientHeight).length);
      expect(scrolled).toBe(0);
    });
  }

  test("the row labels of a heatmap with many rows do not overlap", async ({ page }) => {
    const names = Array.from({ length: 40 }, (_, i) => `Store ${i + 1}`);
    const b = await openOne(
      page,
      grid(names, (x, y) => x + y, 3),
    );
    await expect(b.locator(CELL)).toHaveCount(120);
    const ticks = await boxes(b.locator(".recharts-yAxis-tick-labels text"));
    expect(ticks.length).toBeGreaterThan(5);
    ticks.sort((a, c) => a.top - c.top);
    for (let i = 1; i < ticks.length; i++) expect(overlap(ticks[i - 1]!, ticks[i]!)).toBe(false);
  });

  // The 1px outline between cells is painted over them: on rows a few pixels high it would hide the colours.
  for (const [rows, outlined] of [
    [40, true],
    [300, false],
  ] as const) {
    test(`a heatmap with ${rows} rows ${outlined ? "has" : "drops"} the outline between cells`, async ({
      page,
    }) => {
      const names = Array.from({ length: rows }, (_, i) => `Store ${i + 1}`);
      const b = await openOne(
        page,
        grid(names, (x, y) => x + y, 1),
      );
      await expect(b.locator(CELL)).toHaveCount(rows);
      await expect(b.locator(`${CELL} rect[stroke]`)).toHaveCount(outlined ? rows : 0);
    });
  }

  test("long row names leave a printed heatmap its cells", async ({ page }) => {
    const chart = grid(["A long store name ".repeat(5), "B"], (x, y) => x + y, 6);
    await serveChart(page, chart);
    await page.goto(
      `${e2eUrl("one", { width: 1280, target: "print" })}&docUrl=${encodeURIComponent(CHART_URL)}`,
    );
    const b = await settled(page, "one");
    const [svg] = await boxes(b.locator("svg.recharts-surface"));
    const [cell] = await boxes(b.locator(`${CELL} rect:first-child`).first());
    expect(cell!.width * 6).toBeGreaterThan(svg!.width * 0.55);
  });

  test("a zero stage has its name and value but no shape; a null row is reported", async ({
    page,
  }) => {
    const b = await openOne(page, {
      columns: { stage: ["string", "Stage"], users: ["number", "Users"] },
      rows: [
        { stage: "Visit", users: 1000 },
        { stage: "Trial", users: 0 },
        { stage: "Again", users: 50 },
        { stage: "Paid", users: 0 },
        { stage: "Lost", users: null },
      ],
      props: { chartType: "funnel", x: "stage", series: [{ field: "users" }] },
    });
    const stages = b.locator("[data-distill-funnel-stage]");
    await expect(stages).toHaveCount(4);
    await expect(stages.locator("path")).toHaveCount(2);
    await expect(stages.nth(3)).toContainText("Paid");
    type Probe = { events: { kind: string; diagnostics?: { code: string; blockId?: string }[] }[] };
    await expect
      .poll(() =>
        page.evaluate(() =>
          (window as unknown as { __distill: Probe }).__distill.events
            .flatMap((e) => (e.kind === "diagnostics" ? (e.diagnostics ?? []) : []))
            .filter((d) => d.code === "chart_value_skipped")
            .map((d) => d.blockId),
        ),
      )
      .toEqual(["one"]);
  });
});

test.describe("one row", () => {
  // Recharts draws a line or an area over one point as a dot alone: that is the whole drawing, not an unfinished one.
  const columns: Parameters<typeof serveChart>[1]["columns"] = {
    month: ["string", "Month"],
    sales: ["number", "Sales"],
    cost: ["number", "Cost"],
  };
  const rows = [{ month: "Jan", sales: 10, cost: 5 }];
  const series = [{ field: "sales" }, { field: "cost" }];
  const cases = {
    line: { chartType: "line", series },
    area: { chartType: "area", series },
    composed: { chartType: "line", series: [series[0], { field: "cost", type: "area" }] },
  };
  for (const [name, props] of Object.entries(cases)) {
    test(`${name}: settles without waiting for the ready timeout`, async ({ page }) => {
      const b = await openOne(page, { columns, rows, props: { x: "month", ...props } });
      await expect(b.locator(".recharts-line-dot, .recharts-area-dot")).toHaveCount(2);
    });
  }
});
