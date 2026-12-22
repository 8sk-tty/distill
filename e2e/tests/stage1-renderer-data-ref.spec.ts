// T1.4 data layer, observed with the real table: the resolver calls the store makes for a ref dataset
// on screen (the first page, and later ranges only when the table asks for them; every page up to maxRows
// on a slide), the print fetch, and StrictMode safety. Scroll windows, eviction, sort aborts, failed-page
// retry and the DOM row bound are proven by `bun test` (packages/react/test/data-*.test.ts) and by the
// table / T1.13 specs.
// No fixed sleeps: every wait is a condition (a poll, or the readiness attribute the renderer exposes).
import { expect, test, type Page } from "@playwright/test";
import { e2eUrl } from "../fixtures/samples.ts";

type Call = { sourceKey: string; page: number; aborted: boolean };

const calls = (page: Page): Promise<Call[]> =>
  page.evaluate(() =>
    (window as unknown as { __distill: { resolverCalls: Call[] } }).__distill.resolverCalls.map(
      (c) => ({ ...c }),
    ),
  );

const root = (page: Page) => page.locator("[data-distill-root]");
const frames = (page: Page) =>
  page.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
  );

/**
 * The page is idle: the renderer says it is ready (the table settled, so its requests are done) and
 * two animation frames have passed, which is when a wrongly duplicated call would already show up.
 */
async function settle(page: Page): Promise<void> {
  await expect(root(page)).toHaveAttribute("data-distill-ready", "true");
  await frames(page);
}

/**
 * The calls are exactly `expected` (sorted by page) right after ready, and still are once the network has
 * been idle and two more frames have passed: a late duplicate (a remount, a retry, a scroll fetch) shows up there.
 */
async function expectCalls(page: Page, expected: Call[]): Promise<void> {
  const sorted = async () => (await calls(page)).slice().sort((a, b) => a.page - b.page);
  expect(await sorted()).toEqual(expected);
  await page.waitForLoadState("networkidle");
  await frames(page);
  expect(await sorted()).toEqual(expected);
}

test.describe("ref dataset on screen (StrictMode page)", () => {
  test("requests page 0 exactly once, never aborts it, and nothing else", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(e2eUrl("clean/ref-table"));
    await expect.poll(async () => (await calls(page)).length).toBeGreaterThan(0);
    await settle(page);
    await expectCalls(page, [{ sourceKey: "orders", page: 0, aborted: false }]);
    expect(errors).toEqual([]);
  });

  test("a slow resolver is not aborted by the StrictMode remount (loading state stays alive)", async ({
    page,
  }) => {
    await page.goto(e2eUrl("clean/ref-table", { delay: 2500 }));
    await expect.poll(async () => (await calls(page)).length).toBeGreaterThan(0);
    // still loading: the table shows its busy placeholder and the page is not ready
    await expect(page.locator('[data-distill-root] [aria-busy="true"]').first()).toBeVisible();
    await expect(root(page)).not.toHaveAttribute("data-distill-ready", "true");
    expect(await calls(page)).toEqual([{ sourceKey: "orders", page: 0, aborted: false }]);
    // resolved: the placeholder is gone and the same single call is the only one
    await settle(page);
    await expect(page.locator('[data-distill-root] [aria-busy="true"]')).toHaveCount(0);
    await expectCalls(page, [{ sourceKey: "orders", page: 0, aborted: false }]);
  });
});

test.describe("ref dataset in the print tree (target=print, maxRows 200 in the sample)", () => {
  test("fetches the pages covering maxRows once each (pages 0 and 1), none aborted", async ({
    page,
  }) => {
    await page.goto(e2eUrl("clean/ref-table", { target: "print" }));
    await expect.poll(async () => (await calls(page)).length).toBeGreaterThanOrEqual(2);
    await settle(page);
    await expectCalls(page, [
      { sourceKey: "orders", page: 0, aborted: false },
      { sourceKey: "orders", page: 1, aborted: false },
    ]);
  });

  test("a dataset smaller than maxRows fetches only the pages it has", async ({ page }) => {
    await page.goto(e2eUrl("clean/ref-table", { target: "print", rows: 120 }));
    await expect.poll(async () => (await calls(page)).length).toBeGreaterThanOrEqual(2);
    await settle(page);
    await expectCalls(page, [
      { sourceKey: "orders", page: 0, aborted: false },
      { sourceKey: "orders", page: 1, aborted: false },
    ]);
  });

  test("an empty dataset makes exactly one request", async ({ page }) => {
    await page.goto(e2eUrl("clean/ref-table", { target: "print", rows: 0 }));
    await expect.poll(async () => (await calls(page)).length).toBeGreaterThan(0);
    await settle(page);
    await expectCalls(page, [{ sourceKey: "orders", page: 0, aborted: false }]);
  });
});

test.describe("ref dataset on a slide (mode=slides, maxRows 200 in the sample)", () => {
  const both = [
    { sourceKey: "orders", page: 0, aborted: false },
    { sourceKey: "orders", page: 1, aborted: false },
  ];

  test("fetches every page up to maxRows without scrolling, and printing fetches nothing more", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(e2eUrl("clean/ref-table", { mode: "slides" }));
    await expect.poll(async () => (await calls(page)).length).toBe(2);
    await settle(page);
    await expectCalls(page, both);
    // Ctrl+P path: beforeprint stacks every slide, which holds the rows already read
    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    await expect(page.locator("[data-distill-root] tbody tr")).toHaveCount(200);
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    await page.pdf();
    await settle(page);
    await expectCalls(page, both);
    expect(errors).toEqual([]);
  });
});
