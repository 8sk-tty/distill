// T1.7 chart block. Runs against the samples (bar / line / area in clean/monthly-report,
// stacked bar in clean/kpi-dashboard). The chart inside a non-active switch candidate is not
// mounted, so nothing here asserts on it.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { PRINT_CHART } from "../../packages/react/src/internal/geometry.ts";
import { e2eUrl } from "../fixtures/samples.ts";

const EVIDENCE = join(import.meta.dirname, "../../.devflow/evidence");
mkdirSync(EVIDENCE, { recursive: true });

const SHAPES = {
  bar: ".recharts-bar-rectangle",
  line: ".recharts-line-curve",
  area: ".recharts-area-area",
} as const;

/** Charts that are mounted (and so must settle) in each sample, by block id. */
const EXPECTED = {
  "clean/monthly-report": [
    { id: "sales-chart", type: "bar", series: 1 },
    { id: "mrr-chart", type: "line", series: 1 },
    { id: "tokyo", type: "area", series: 1 }, // first candidate of the "region" switch
  ],
  "clean/kpi-dashboard": [{ id: "stack", type: "bar", series: 2 }],
} as const;

type SampleName = keyof typeof EXPECTED;

async function open(page: Page, sample: string, options: Parameters<typeof e2eUrl>[1] = {}) {
  await page.goto(e2eUrl(sample, options));
  await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-ready", "true");
}

function chartOf(page: Page, id: string) {
  return page.locator(`[data-distill-block="${id}"] [data-distill-chart]`);
}

async function allSettled(page: Page, ids: readonly string[]) {
  for (const id of ids) await expect(chartOf(page, id)).toHaveAttribute("data-distill-settled", "success", { timeout: 15_000 });
}

async function noHorizontalOverflow(page: Page) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
}

for (const sample of Object.keys(EXPECTED) as SampleName[]) {
  for (const mode of ["dashboard", "report"] as const) {
    for (const width of [390, 1280] as const) {
      test(`${sample} ${mode} @${width}: charts render series, settle "success", no errors, no page overflow`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await open(page, sample, { mode, width });
        const charts = EXPECTED[sample];
        await allSettled(page, charts.map((c) => c.id));
        for (const c of charts) {
          const chart = chartOf(page, c.id);
          await expect(chart).toHaveCount(1);
          await expect(chart.locator("svg.recharts-surface")).toHaveCount(1);
          await expect(chart.locator(`g.recharts-${c.type}`)).toHaveCount(c.series);
          expect(await chart.locator(SHAPES[c.type]).count()).toBeGreaterThan(0);
          // role="img" named after the block title; the legend is real text outside it.
          const plot = chart.locator('[role="img"]');
          await expect(plot).toHaveCount(1);
          expect((await plot.getAttribute("aria-label")) ?? "").not.toBe("");
          expect((await chart.locator("[data-distill-chart-legend]").innerText()).trim().length).toBeGreaterThan(0);
        }
        expect(await page.evaluate(() => (window as unknown as { __distill?: { errors: number } }).__distill?.errors)).toBe(0);
        await noHorizontalOverflow(page);
        // No inline hex colours anywhere in the chart markup (colours are var(--ds-chart-N)).
        const html = await page.locator("[data-distill-chart]").first().evaluate((el) => el.outerHTML);
        expect(html).not.toMatch(/(?:fill|stroke|background)(?:-color)?[=:]\s*"?#[0-9a-fA-F]{3,8}/);
        await page.screenshot({ path: join(EVIDENCE, `chart-${sample.split("/")[1]}-${mode}-${width}.png`), fullPage: true });
      });
    }
  }
}

test("series use the chart colour variables, cycling by series index", async ({ page }) => {
  await open(page, "clean/kpi-dashboard");
  await allSettled(page, ["stack"]);
  const fills = await chartOf(page, "stack")
    .locator("g.recharts-bar")
    .evaluateAll((groups) => groups.map((g) => g.querySelector(".recharts-bar-rectangle path, .recharts-bar-rectangle rect")?.getAttribute("fill")));
  expect(fills).toEqual(["var(--ds-chart-1)", "var(--ds-chart-2)"]);
});

test("target=print report: every chart has exactly the PRINT_CHART size (full or half)", async ({ page }) => {
  await open(page, "clean/monthly-report", { mode: "report", target: "print" });
  const ids = EXPECTED["clean/monthly-report"].map((c) => c.id);
  await allSettled(page, ids);
  const sizes: { id: string; w: number; h: number }[] = [];
  for (const id of ids) {
    const svg = chartOf(page, id).locator("svg.recharts-surface");
    const box = await svg.boundingBox();
    sizes.push({ id, w: Math.round(box?.width ?? 0), h: Math.round(box?.height ?? 0) });
  }
  const allowed = [PRINT_CHART.full, PRINT_CHART.half];
  for (const s of sizes) expect(allowed.some((a) => a.width === s.w && a.height === s.h), `${s.id} is ${s.w}x${s.h}`).toBe(true);
  // The sizes do not depend on the viewport: a narrow viewport gives the same numbers.
  await page.setViewportSize({ width: 390, height: 900 });
  await page.waitForTimeout(300);
  for (const s of sizes) {
    const box = await chartOf(page, s.id).locator("svg.recharts-surface").boundingBox();
    expect({ w: Math.round(box?.width ?? 0), h: Math.round(box?.height ?? 0) }).toEqual({ w: s.w, h: s.h });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({ path: join(EVIDENCE, "chart-monthly-report-print.png"), fullPage: true });
});

// ---- Motion ---------------------------------------------------------------------------------
// Recharts animates with JavaScript (not CSS animations or the Web Animations API), so
// `document.getAnimations()` is empty in every case and proves nothing. The probe instead counts
// the MutationObserver batches (= frames) in which the chart SVG changed an attribute. A static
// chart is written in a few passes (mount, then the Y axis re-measures its labels); an animating
// series rewrites its geometry on every frame. Batch counts shrink when frames are dropped under
// load, so "animated" is proven differently: the height of the first bar at the moment it enters
// the DOM is far below its final height (an animation grows it from 0).
const MUTATION_PROBE = () => {
  const w = window as unknown as { __chartBatches: number; __firstBarHeight?: number };
  w.__chartBatches = 0;
  new MutationObserver((records) => {
    if (records.some((r) => r.type === "attributes" && (r.target as Element).closest?.("svg.recharts-surface"))) w.__chartBatches++;
    if (w.__firstBarHeight === undefined) {
      const bar = document.querySelector(".recharts-bar-rectangle");
      if (bar) w.__firstBarHeight = bar.getBoundingClientRect().height;
    }
  }).observe(document, { subtree: true, attributes: true, childList: true });
};
const batches = (page: Page) => page.evaluate(() => (window as unknown as { __chartBatches: number }).__chartBatches);
const barGrowth = (page: Page) =>
  page.evaluate(() => {
    const first = (window as unknown as { __firstBarHeight?: number }).__firstBarHeight ?? -1;
    const final = document.querySelector(".recharts-bar-rectangle")?.getBoundingClientRect().height ?? -1;
    return { first, final };
  });
const STATIC_MAX_BATCHES = 5;

/** After every chart reported success the geometry must not change any more. */
async function expectFrozen(page: Page, ids: readonly string[]) {
  await allSettled(page, ids);
  const atSettle = await batches(page);
  await page.waitForTimeout(800);
  expect(await batches(page)).toBe(atSettle);
}

test.describe("motion", () => {
  test.describe("prefers-reduced-motion: reduce (+ dark scheme)", () => {
    test.use({ reducedMotion: "reduce", colorScheme: "dark" });
    test("dashboard chart does not animate", async ({ page }) => {
      await page.addInitScript(MUTATION_PROBE);
      await open(page, "clean/monthly-report", { mode: "dashboard" });
      await expectFrozen(page, ["sales-chart", "mrr-chart"]);
      expect(await batches(page)).toBeLessThanOrEqual(STATIC_MAX_BATCHES);
      const { first, final } = await barGrowth(page);
      expect(first).toBeGreaterThan(final * 0.9);
      await page.screenshot({ path: join(EVIDENCE, "chart-monthly-report-dashboard-dark-reduced-motion.png"), fullPage: true });
    });
  });

  test("report mode never animates, even without a motion preference", async ({ page }) => {
    await page.addInitScript(MUTATION_PROBE);
    await open(page, "clean/monthly-report", { mode: "report" });
    await expectFrozen(page, ["sales-chart", "mrr-chart"]);
    expect(await batches(page)).toBeLessThanOrEqual(STATIC_MAX_BATCHES);
  });

  test("target=print never animates", async ({ page }) => {
    await page.addInitScript(MUTATION_PROBE);
    await open(page, "clean/monthly-report", { mode: "report", target: "print" });
    await expectFrozen(page, ["sales-chart", "mrr-chart"]);
    expect(await batches(page)).toBeLessThanOrEqual(STATIC_MAX_BATCHES);
  });

  test("control: a dashboard without a motion preference does animate, and settles only after it ended", async ({ page }) => {
    await page.addInitScript(MUTATION_PROBE);
    await open(page, "clean/monthly-report", { mode: "dashboard" });
    await expectFrozen(page, ["sales-chart", "mrr-chart"]);
    const { first, final } = await barGrowth(page);
    expect(final).toBeGreaterThan(50);
    expect(first).toBeLessThan(final * 0.8);
  });
});

// ---- Narrow ---------------------------------------------------------------------------------
// `tier` is measured by T1.2 (`useTier`); the stage-0 stub always answers "wide" on screen, so the
// tier-dependent behaviour cannot be observed yet. Written now, enabled at T1.13.
test.describe("narrow tier", () => {
  test.use({ viewport: { width: 390, height: 900 }, hasTouch: true });

  test.fixme("legend sits below the plot at 390 (and above it on a wide box)", async ({ page }) => {
    // fixme: needs the real useTier (T1.2); with the stub the tier is "wide" and the legend is above the plot.
    await open(page, "clean/monthly-report", { mode: "dashboard", width: 390 });
    await allSettled(page, ["sales-chart"]);
    const chart = chartOf(page, "sales-chart");
    const plot = await chart.locator("[data-distill-chart-plot]").boundingBox();
    const legend = await chart.locator("[data-distill-chart-legend]").boundingBox();
    expect(legend!.y).toBeGreaterThan(plot!.y + plot!.height - 1);
  });

  test.fixme("x ticks are thinned at 390 (first and last kept, at most 4 visible)", async ({ page }) => {
    // fixme: needs the real useTier (T1.2).
    await open(page, "clean/monthly-report", { mode: "dashboard", width: 390 });
    await allSettled(page, ["sales-chart"]);
    const labels = chartOf(page, "sales-chart").locator(".recharts-xAxis .recharts-cartesian-axis-tick-value");
    expect(await labels.count()).toBeLessThanOrEqual(4);
    expect(await labels.count()).toBeGreaterThanOrEqual(2);
  });

  test("tapping a data point opens the tooltip", async ({ page }) => {
    await open(page, "clean/monthly-report", { mode: "dashboard", width: 390 });
    await allSettled(page, ["sales-chart"]);
    const bar = chartOf(page, "sales-chart").locator(".recharts-bar-rectangle").nth(3);
    // Tap by coordinates: Playwright's own "element is stable" wait can hang on a busy machine.
    await bar.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const box = await bar.boundingBox();
    expect(box).not.toBeNull();
    await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height / 2);
    const tooltip = chartOf(page, "sales-chart").locator(".recharts-tooltip-wrapper");
    await expect(tooltip).toBeVisible();
    await expect(tooltip.locator(".recharts-tooltip-item")).toHaveCount(1);
    await page.screenshot({ path: join(EVIDENCE, "chart-monthly-report-dashboard-390-tooltip.png") });
  });
});
