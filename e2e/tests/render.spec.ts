// T2.4 rendering acceptance: every clean sample x mode (dashboard, report) x width (390 / 768 / 1280).
//
// Two kinds of tests:
//  1. "renders" tests always run: the page loads, the root becomes ready, there is no console error or
//     page error, `window.__distill` agrees with samples/manifest.json (no renderer diagnostics, no
//     failed resolver, only the resolvers the manifest lists) and, at 390 px, the PAGE does not scroll
//     sideways. They carry `@cross-browser`, so `pnpm --filter distill-e2e test:xb` also runs them in
//     firefox and webkit.
//  2. "visual" tests (toHaveScreenshot) run ONLY when E2E_BASELINES=1. The baselines are committed
//     (darwin only, `-chromium-darwin`); the user reviews changes to them on the PR. Without the flag
//     these tests are skipped.
//
// Generate (or refresh) the baselines locally, from the worktree root:
//   E2E_BASELINES=1 PLAYGROUND_PORT=<port> pnpm --filter distill-e2e exec playwright test --project=chromium tests/render.spec.ts --update-snapshots
// Compare against existing baselines (no --update-snapshots):
//   E2E_BASELINES=1 PLAYGROUND_PORT=<port> pnpm --filter distill-e2e exec playwright test --project=chromium tests/render.spec.ts
// Always pass --project=chromium: a bare `playwright test` also starts the firefox and webkit projects, which run the
// `@cross-browser` tests and fail on a machine where only chromium is installed.
// (`pnpm e2e -- <file>` does not forward the file filter; it runs the whole suite, so never combine it
// with --update-snapshots.)
// Snapshots land in e2e/tests/render.spec.ts-snapshots/ (not committed). Locale ja-JP, time zone
// Asia/Tokyo and the diff tolerance come from e2e/playwright.config.ts.
import { expect, test, type Page } from "@playwright/test";
import { manifest, manifestSampleUrl, MODES, WIDTHS } from "../fixtures/samples.ts";

interface Probe {
  ready: boolean;
  errors: number;
  events: { kind: string; diagnostics?: { code: string }[] }[];
  resolverCalls: { sourceKey: string; page: number; aborted: boolean }[];
}

const probe = (page: Page) =>
  page.evaluate(() => (window as unknown as { __distill: Probe }).__distill);
const frames = (page: Page) =>
  page.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
  );
const root = (page: Page) => page.locator("[data-distill-root]");

/** Collects console errors and uncaught page errors from before the first navigation. */
function watchConsole(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}

/** The viewport AND the renderer box get the same width. A sample with a cursor dataset gets the cursor fixture. */
async function open(page: Page, sample: string, mode: string, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(manifestSampleUrl(sample, { mode, width }));
}

/**
 * Chart settle: the root is ready (blocks registered and settled), then two animation frames. The wait is longer than
 * the library's own limit (`readyTimeout`, 10 s by default), after which it reports the unfinished blocks as errors:
 * a slow machine is not a failure before that, and a chart that never finishes still fails `data-distill-errors`.
 */
async function waitSettled(page: Page) {
  await expect(root(page)).toHaveAttribute("data-distill-ready", "true", { timeout: 15_000 });
  await frames(page);
}

const samples = Object.keys(manifest.clean);

test.describe("clean samples render", { tag: "@cross-browser" }, () => {
  for (const sample of samples) {
    for (const mode of MODES) {
      for (const width of WIDTHS) {
        test(`${sample} / ${mode} / ${width}`, async ({ page }) => {
          const consoleErrors = watchConsole(page);
          await open(page, `clean/${sample}`, mode, width);
          await waitSettled(page);

          await expect(root(page)).toHaveAttribute("data-distill-mode", mode);
          await expect(root(page)).toHaveAttribute("data-distill-errors", "0");

          // `window.__distill` against the manifest: a clean sample reports nothing, no block failed, and
          // the only resolvers called are the ones the manifest lists for it.
          const p = await probe(page);
          expect(p.ready).toBe(true);
          expect(p.errors, "blocks that ended in error").toBe(0);
          expect(p.events, `events: ${JSON.stringify(p.events)}`).toEqual([]);
          const wanted = manifest.clean[sample]?.resolvers ?? [];
          const called = [...new Set(p.resolverCalls.map((c) => c.sourceKey))].sort();
          expect(called, `resolver calls: ${JSON.stringify(p.resolverCalls)}`).toEqual(
            [...wanted].sort(),
          );

          // At phone width the PAGE must not scroll sideways (tables scroll inside their own region).
          if (width === 390) {
            const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
            expect(scrollWidth, `document scrollWidth ${scrollWidth} > 390`).toBeLessThanOrEqual(
              390,
            );
          }

          expect(consoleErrors).toEqual([]);
        });
      }
    }
  }
});

// Only the top region of an extremely tall page is captured. Chromium cannot capture pages taller than
// 16 000 px. Since fix round 2 the 100k-row ref table scrolls inside its block at every tier (also for a
// host that passes no scrollElement), so no clean sample is that tall any more; the guard stays as a
// safety net for a taller sample.
// For such pages the viewport is fixed to width x CLIP_HEIGHT and only that top region (clip) is
// compared. Pages below the limit are captured in full.
const MAX_CAPTURE_HEIGHT = 16_000;
const CLIP_HEIGHT = 2400;

test.describe("clean samples visual baselines", () => {
  test.skip(
    !process.env.E2E_BASELINES,
    "visual baselines run only with E2E_BASELINES=1 (see the header of this file)",
  );

  for (const sample of samples) {
    for (const mode of MODES) {
      for (const width of WIDTHS) {
        test(`${sample} / ${mode} / ${width}`, async ({ page }) => {
          await open(page, `clean/${sample}`, mode, width);
          await waitSettled(page);

          const height = await page.evaluate(() => document.documentElement.scrollHeight);
          const name = `${sample}-${mode}-${width}.png`;
          if (height > MAX_CAPTURE_HEIGHT) {
            await page.setViewportSize({ width, height: CLIP_HEIGHT });
            await frames(page);
            await expect(page).toHaveScreenshot(name, {
              clip: { x: 0, y: 0, width, height: CLIP_HEIGHT },
            });
          } else {
            await expect(page).toHaveScreenshot(name, { fullPage: true });
          }
        });
      }
    }
  }
});
