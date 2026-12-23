// example-next /url: a `url` dataset inside `allowedUrls` is loaded through the host's `urlHandler`;
// one outside the list shows the fallback and the function is never called for it.
// Needs E2E_NEXT=1 (see playwright.config.ts).
import { expect, test } from "@playwright/test";
import { nextPort } from "../playwright.config.ts";

test.skip(!process.env.E2E_NEXT, "set E2E_NEXT=1 to run against apps/example-next");
// The first request compiles the route (next dev), so allow a generous timeout.
test.setTimeout(180_000);

test("only the allowed URL reaches urlHandler, once for all its blocks", async ({ page }) => {
  await page.goto(`http://localhost:${nextPort}/url`, { waitUntil: "domcontentloaded" });
  const root = page.locator("[data-distill-root]");
  await expect(root).toHaveAttribute("data-distill-ready", "true", { timeout: 120_000 });

  await expect(page.locator("[data-distill-block=allowed-table] tbody")).toContainText("East");
  await expect(page.locator("[data-distill-block=allowed-chart] svg").first()).toBeVisible();
  await expect(
    page.locator('[data-distill-block=refused-table] [data-fallback="data-error"]'),
  ).toBeVisible();

  const demo = await page.evaluate(
    () => (window as { __distillUrlDemo?: { urls: string[]; codes: string[] } }).__distillUrlDemo,
  );
  expect(demo?.urls).toEqual(["https://data.example.com/reports/sales.json"]);
  expect(demo?.codes).toContain("url_not_allowed");
});
