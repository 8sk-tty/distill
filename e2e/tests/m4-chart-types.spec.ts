// M4 chart types on the real components (samples/clean/m4-charts.json, docs/design/v1/m4.md 3.9): what is only
// visible in a browser. The heatmap: cell sizes and labels, the empty cell, the horizontal scroll of the figure frame,
// text contrast in both colour schemes, tooltips, and axe. The numbers each type draws are unit tests (chart-*.test.ts).
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import {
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
