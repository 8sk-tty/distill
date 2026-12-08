// T1.3 readiness, observable part. Only a sample without a chart or a ref table is used: with
// the stubs of the other teams in this worktree, async blocks are not wired yet (those cases are
// proven by the manager after the merge).
// Limit: the e2e page's probe only keeps the LAST onReady info, so "once per generation"
// cannot be counted here; it is proven by the controller tests (test/ready.controller.test.ts).
import { expect, test } from "@playwright/test";
import { e2eUrl } from "../fixtures/samples.ts";

declare global {
  interface Window {
    __distill?: { ready: boolean; errors: number; events: unknown[]; resolverCalls: unknown[] };
  }
}

test("reserved/segmented-switch becomes ready with 0 errors (StrictMode page)", async ({ page }) => {
  await page.goto(e2eUrl("reserved/segmented-switch"));
  const root = page.locator("[data-distill-root]");
  await expect(root).toHaveAttribute("data-distill-ready", "true");
  await expect(root).toHaveAttribute("data-distill-errors", "0");
  await expect.poll(() => page.evaluate(() => window.__distill?.ready)).toBe(true);
  expect(await page.evaluate(() => window.__distill?.errors)).toBe(0);
  const timeouts = await page.evaluate(
    () => (window.__distill?.events ?? []).filter((e) => JSON.stringify(e).includes("ready_timeout")).length,
  );
  expect(timeouts).toBe(0);
});

test("the ready attribute stays put after it was set (no flapping once ready)", async ({ page }) => {
  await page.goto(e2eUrl("reserved/segmented-switch", { mode: "report" }));
  const root = page.locator("[data-distill-root]");
  await expect(root).toHaveAttribute("data-distill-ready", "true");
  await page.waitForTimeout(300);
  await expect(root).toHaveAttribute("data-distill-ready", "true");
  await expect(root).toHaveAttribute("data-distill-errors", "0");
});
