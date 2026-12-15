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
  // The 30 s ready timeout dates from when the narrow 100k-row ref table scrolled with the page (millions of px).
  // That table now scrolls inside its block at every tier; the timeout is left as it was.
  await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-ready", "true", {
    timeout: 30_000,
  });
}

function chartOf(page: Page, id: string) {
  return page.locator(`[data-distill-block="${id}"] [data-distill-chart]`);
}

async function allSettled(page: Page, ids: readonly string[]) {
  for (const id of ids)
    await expect(chartOf(page, id)).toHaveAttribute("data-distill-settled", "success", {
      timeout: 15_000,
    });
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
      test(`${sample} ${mode} @${width}: charts render series, settle "success", no errors, no page overflow`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 900 });
        await open(page, sample, { mode, width });
        const charts = EXPECTED[sample];
        await allSettled(
          page,
          charts.map((c) => c.id),
        );
        for (const c of charts) {
          const chart = chartOf(page, c.id);
          await expect(chart).toHaveCount(1);
          await expect(chart.locator("svg.recharts-surface")).toHaveCount(1);
          await expect(chart.locator(`g.recharts-${c.type}`)).toHaveCount(c.series);
          expect(await chart.locator(SHAPES[c.type]).count()).toBeGreaterThan(0);
          // role="img" carries the automatic alt text; the legend is real text outside it, and only
          // charts with two or more series have one (a single series is named by the block title).
          const plot = chart.locator('[role="img"]');
          await expect(plot).toHaveCount(1);
          expect((await plot.getAttribute("aria-label")) ?? "").not.toBe("");
          const legend = chart.locator("[data-distill-chart-legend]");
          if (c.series >= 2) {
            expect((await legend.innerText()).trim().length).toBeGreaterThan(0);
          } else {
            await expect(legend).toHaveCount(0);
          }
        }
        expect(
          await page.evaluate(
            () => (window as unknown as { __distill?: { errors: number } }).__distill?.errors,
          ),
        ).toBe(0);
        await noHorizontalOverflow(page);
        // No inline hex colours anywhere in the chart markup (colours are var(--ds-series-N)).
        const html = await page
          .locator("[data-distill-chart]")
          .first()
          .evaluate((el) => el.outerHTML);
        expect(html).not.toMatch(/(?:fill|stroke|background)(?:-color)?[=:]\s*"?#[0-9a-fA-F]{3,8}/);
        // monthly-report has a ref table (100k rows). It scrolls inside its block, so the page is short, but
        // only kpi-dashboard is captured full-page; for the others capture the first chart's block.
        const shot = join(EVIDENCE, `chart-${sample.split("/")[1]}-${mode}-${width}.png`);
        if (sample === "clean/kpi-dashboard") await page.screenshot({ path: shot, fullPage: true });
        else
          await page.locator(`[data-distill-block="${charts[0]!.id}"]`).screenshot({ path: shot });
      });
    }
  }
}

test("series use the chart colour variables, cycling by series index", async ({ page }) => {
  await open(page, "clean/kpi-dashboard");
  await allSettled(page, ["stack"]);
  const fills = await chartOf(page, "stack")
    .locator("g.recharts-bar")
    .evaluateAll((groups) =>
      groups.map((g) =>
        g
          .querySelector(".recharts-bar-rectangle path, .recharts-bar-rectangle rect")
          ?.getAttribute("fill"),
      ),
    );
  expect(fills).toEqual(["var(--ds-series-1)", "var(--ds-series-2)"]);
});

test("target=print report: every chart has exactly the PRINT_CHART size (full or half)", async ({
  page,
}) => {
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
  for (const s of sizes)
    expect(
      allowed.some((a) => a.width === s.w && a.height === s.h),
      `${s.id} is ${s.w}x${s.h}`,
    ).toBe(true);
  // The sizes do not depend on the viewport: a narrow viewport gives the same numbers.
  await page.setViewportSize({ width: 390, height: 900 });
  await page.waitForTimeout(300);
  for (const s of sizes) {
    const box = await chartOf(page, s.id).locator("svg.recharts-surface").boundingBox();
    expect({ w: Math.round(box?.width ?? 0), h: Math.round(box?.height ?? 0) }).toEqual({
      w: s.w,
      h: s.h,
    });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await page
    .locator('[data-distill-block="sales-chart"]')
    .screenshot({ path: join(EVIDENCE, "chart-monthly-report-print.png") });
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
    if (
      records.some(
        (r) => r.type === "attributes" && (r.target as Element).closest?.("svg.recharts-surface"),
      )
    )
      w.__chartBatches++;
    if (w.__firstBarHeight === undefined) {
      const bar = document.querySelector(".recharts-bar-rectangle");
      if (bar) w.__firstBarHeight = bar.getBoundingClientRect().height;
    }
  }).observe(document, { subtree: true, attributes: true, childList: true });
};
const batches = (page: Page) =>
  page.evaluate(() => (window as unknown as { __chartBatches: number }).__chartBatches);
const barGrowth = (page: Page) =>
  page.evaluate(() => {
    const first = (window as unknown as { __firstBarHeight?: number }).__firstBarHeight ?? -1;
    const final =
      document.querySelector(".recharts-bar-rectangle")?.getBoundingClientRect().height ?? -1;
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
      await page.locator('[data-distill-block="sales-chart"]').screenshot({
        path: join(EVIDENCE, "chart-monthly-report-dashboard-dark-reduced-motion.png"),
      });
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

  test("control: a dashboard without a motion preference does animate, and settles only after it ended", async ({
    page,
  }) => {
    await page.addInitScript(MUTATION_PROBE);
    await open(page, "clean/monthly-report", { mode: "dashboard" });
    await expectFrozen(page, ["sales-chart", "mrr-chart"]);
    const { first, final } = await barGrowth(page);
    expect(final).toBeGreaterThan(50);
    expect(first).toBeLessThan(final * 0.8);
  });
});

// ---- Narrow ---------------------------------------------------------------------------------
// `tier` comes from the real `useTier` (container query on the renderer box): below 640 px it is
// "narrow", and the legend moves below the plot, the x ticks are thinned and the tooltip opens on tap.
// The legend test uses the two-series `stack` chart of clean/kpi-dashboard: single-series charts have no legend.
test.describe("narrow tier", () => {
  test.use({ viewport: { width: 390, height: 900 }, hasTouch: true });
  // These load the page twice (the 90 s timeout predates the inner scroller; see the note in open()).
  test.setTimeout(90_000);

  const legendAndPlot = async (page: Page) => {
    const chart = chartOf(page, "stack");
    const plot = await chart.locator("[data-distill-chart-plot]").boundingBox();
    const legend = await chart.locator("[data-distill-chart-legend]").boundingBox();
    expect(plot).not.toBeNull();
    expect(legend).not.toBeNull();
    return { plot: plot!, legend: legend! };
  };

  test("legend sits below the plot at 390, and above it on a wide box", async ({ page }) => {
    await open(page, "clean/kpi-dashboard", { mode: "dashboard", width: 390 });
    await expect(page.locator("[data-distill-root]")).toHaveAttribute(
      "data-distill-tier",
      "narrow",
    );
    await allSettled(page, ["stack"]);
    const narrow = await legendAndPlot(page);
    expect(narrow.legend.y).toBeGreaterThanOrEqual(narrow.plot.y + narrow.plot.height - 1);
    // wide: same page at a wide box
    await page.setViewportSize({ width: 1280, height: 900 });
    await open(page, "clean/kpi-dashboard", { mode: "dashboard", width: 1280 });
    await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-tier", "wide");
    await allSettled(page, ["stack"]);
    const wide = await legendAndPlot(page);
    expect(wide.legend.y + wide.legend.height).toBeLessThanOrEqual(wide.plot.y + 1);
  });

  test("x ticks are thinned at 390 (first and last kept, 2 to 4 distinct labels), all shown on wide", async ({
    page,
  }) => {
    const labelsOf = () =>
      // SVG <text> has no innerText: read textContent.
      chartOf(page, "sales-chart")
        .locator(".recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value")
        .evaluateAll((els) => els.map((e) => (e.textContent ?? "").trim()));
    await open(page, "clean/monthly-report", { mode: "dashboard", width: 390 });
    await expect(page.locator("[data-distill-root]")).toHaveAttribute(
      "data-distill-tier",
      "narrow",
    );
    await allSettled(page, ["sales-chart"]);
    const narrow = await labelsOf();
    expect(narrow.length).toBeGreaterThanOrEqual(2);
    expect(narrow.length).toBeLessThanOrEqual(4);
    expect(new Set(narrow).size).toBe(narrow.length);
    // sales-chart has 12 months, first 2025-12, last 2026-11 (any date format keeps the year and month digits)
    expect(narrow[0]).toMatch(/2025.*12|12.*2025/);
    expect(narrow[narrow.length - 1]).toMatch(/2026.*11|11.*2026/);
    await page.setViewportSize({ width: 1280, height: 900 });
    await open(page, "clean/monthly-report", { mode: "dashboard", width: 1280 });
    await allSettled(page, ["sales-chart"]);
    expect((await labelsOf()).length).toBeGreaterThan(narrow.length);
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
    await page.screenshot({
      path: join(EVIDENCE, "chart-monthly-report-dashboard-390-tooltip.png"),
    });
  });
});

// ---- Readiness -------------------------------------------------------------------------------
// data-distill-ready must turn "true" only after every mounted chart reported "success". The probe
// records the charts' settle attributes at the moment the attribute flips (MutationObserver callbacks
// run before the next frame, so this is the state the flip was decided on).
const READY_PROBE = () => {
  const w = window as unknown as { __atReady?: (string | null)[] };
  new MutationObserver(() => {
    const root = document.querySelector("[data-distill-root]");
    if (root?.getAttribute("data-distill-ready") === "true" && w.__atReady === undefined) {
      w.__atReady = [...document.querySelectorAll("[data-distill-chart]")].map((c) =>
        c.getAttribute("data-distill-settled"),
      );
    }
  }).observe(document, {
    subtree: true,
    attributes: true,
    attributeFilter: ["data-distill-ready", "data-distill-settled"],
  });
};

for (const mode of ["dashboard", "report"] as const) {
  test(`readiness (${mode}): data-distill-ready turns true only after the charts settled`, async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.addInitScript(READY_PROBE);
    await open(page, "clean/monthly-report", { mode });
    const atReady = await page.evaluate(
      () => (window as unknown as { __atReady?: (string | null)[] }).__atReady,
    );
    expect(atReady, "the ready flip was observed").toBeDefined();
    // dashboard mounts the active switch candidate only (3 charts); report mounts both candidates (4).
    expect(atReady!.length, "every mounted chart exists when ready flips").toBe(
      mode === "dashboard" ? 3 : 4,
    );
    expect(atReady!.every((v) => v === "success")).toBe(true);
    await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-errors", "0");
  });
}
