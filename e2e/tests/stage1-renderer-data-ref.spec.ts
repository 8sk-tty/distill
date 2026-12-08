// T1.4 data layer, observable on the stubs. The stub Table never calls `ensureRange` and never
// reports settled, so only what the store does on its own is visible here: the first page, the
// print fetch, StrictMode safety. Scroll windows, eviction, sort aborts, failed-page retry and the
// DOM row bound are proven by `bun test` (packages/react/test/data-*.test.ts) and, with the real
// table, by the manager after the merge ([M]).
import { expect, test, type Page } from "@playwright/test";
import { e2eUrl } from "../fixtures/samples.ts";

type Call = { sourceKey: string; page: number; aborted: boolean };

const calls = (page: Page): Promise<Call[]> => page.evaluate(() => (window as unknown as { __distill: { resolverCalls: Call[] } }).__distill.resolverCalls.map((c) => ({ ...c })));

async function settle(page: Page): Promise<void> {
  // The e2e page is idle after the first requests; give late (wrongly duplicated) calls a chance to show up.
  await page.waitForTimeout(600);
}

test.describe("ref dataset on screen (StrictMode page)", () => {
  test("requests page 0 exactly once, never aborts it, and nothing else", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(e2eUrl("clean/ref-table"));
    await expect.poll(async () => (await calls(page)).length).toBeGreaterThan(0);
    await settle(page);
    expect(await calls(page)).toEqual([{ sourceKey: "orders", page: 0, aborted: false }]);
    expect(errors).toEqual([]);
  });

  test("a slow resolver is not aborted by the StrictMode remount (loading state stays alive)", async ({ page }) => {
    await page.goto(e2eUrl("clean/ref-table", { delay: 800 }));
    await expect.poll(async () => (await calls(page)).length).toBeGreaterThan(0);
    await page.waitForTimeout(300); // still loading
    expect(await calls(page)).toEqual([{ sourceKey: "orders", page: 0, aborted: false }]);
    await page.waitForTimeout(900); // resolved
    expect(await calls(page)).toEqual([{ sourceKey: "orders", page: 0, aborted: false }]);
  });
});

test.describe("ref dataset in the print tree (target=print, maxRows 200 in the sample)", () => {
  test("fetches the pages covering maxRows once each (pages 0 and 1), none aborted", async ({ page }) => {
    await page.goto(e2eUrl("clean/ref-table", { target: "print" }));
    await expect.poll(async () => (await calls(page)).length).toBeGreaterThanOrEqual(2);
    await settle(page);
    const all = (await calls(page)).slice().sort((a, b) => a.page - b.page);
    expect(all).toEqual([
      { sourceKey: "orders", page: 0, aborted: false },
      { sourceKey: "orders", page: 1, aborted: false },
    ]);
  });

  test("a dataset smaller than maxRows fetches only the pages it has", async ({ page }) => {
    await page.goto(e2eUrl("clean/ref-table", { target: "print", rows: 120 }));
    await expect.poll(async () => (await calls(page)).length).toBeGreaterThanOrEqual(2);
    await settle(page);
    expect((await calls(page)).map((c) => c.page).sort()).toEqual([0, 1]);
  });

  test("an empty dataset makes exactly one request", async ({ page }) => {
    await page.goto(e2eUrl("clean/ref-table", { target: "print", rows: 0 }));
    await expect.poll(async () => (await calls(page)).length).toBeGreaterThan(0);
    await settle(page);
    expect(await calls(page)).toEqual([{ sourceKey: "orders", page: 0, aborted: false }]);
  });
});
