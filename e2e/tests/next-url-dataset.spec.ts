// example-next /url: a `url` dataset inside `allowedUrls` is loaded through the host's `urlHandler`;
// one outside the list shows the fallback and the function is never called for it. Its table also keeps a
// pending CSV export, and the focus after a retry, when the rows arrive.
// Needs E2E_NEXT=1 (see playwright.config.ts).
import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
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

test("a chart waits on its skeleton for the rows, then settles without an error", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const host = window as { __distillUrlDemo?: object; __distillUrlRelease?: () => void };
    const hold = new Promise<void>((resolve) => (host.__distillUrlRelease = resolve));
    host.__distillUrlDemo = { urls: [], codes: [], hold };
  });
  await page.goto(`http://localhost:${nextPort}/url`, { waitUntil: "domcontentloaded" });
  const root = page.locator("[data-distill-root]");
  await page.waitForFunction(
    () => (window as { __distillUrlDemo?: { urls: string[] } }).__distillUrlDemo?.urls.length === 1,
    undefined,
    { timeout: 120_000 },
  );

  const chart = page.locator("[data-distill-block=allowed-chart]");
  await expect(chart).toBeVisible();
  await expect(chart.locator("[data-fallback]")).toHaveCount(0);
  await expect(chart.locator("svg")).toHaveCount(0);
  await expect(root).not.toHaveAttribute("data-distill-ready", "true");

  await page.evaluate(() =>
    (window as { __distillUrlRelease?: () => void }).__distillUrlRelease?.(),
  );
  await expect(root).toHaveAttribute("data-distill-ready", "true");
  await expect(chart.locator("svg").first()).toBeVisible();
  // the refused table is the only error
  await expect(root).toHaveAttribute("data-distill-errors", "1");
});

/** Opens /url with `__distillUrlDemo` set before any script of the page runs. */
async function openDemo(page: Page, { hold = false, failures = 0 }): Promise<void> {
  await page.addInitScript(
    ([wait, left]) => {
      const host = window as { __distillUrlDemo?: object; __distillUrlRelease?: () => void };
      const held = wait
        ? new Promise<void>((resolve) => (host.__distillUrlRelease = resolve))
        : undefined;
      host.__distillUrlDemo = { urls: [], codes: [], hold: held, failures: left };
    },
    [hold, failures] as const,
  );
  await page.goto(`http://localhost:${nextPort}/url`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    () => (window as { __distillUrlDemo?: { urls: string[] } }).__distillUrlDemo?.urls.length === 1,
    undefined,
    { timeout: 120_000 },
  );
}

test("an export asked for while the rows load makes the file once they arrive", async ({
  page,
}) => {
  await openDemo(page, { hold: true });
  const table = page.locator("[data-distill-block=allowed-table]");
  const button = table.getByRole("button", { name: /Export CSV/ });
  await button.click();
  await expect(table.getByText("Exporting")).toBeAttached();

  const download = page.waitForEvent("download", { timeout: 30_000 });
  await page.evaluate(() =>
    (window as { __distillUrlRelease?: () => void }).__distillUrlRelease?.(),
  );
  const csv = readFileSync(await (await download).path(), "utf8");
  expect(csv).toContain("East");
  await expect(table.getByText("CSV exported")).toBeAttached();
  await expect(button).not.toHaveAttribute("aria-disabled", "true");
});

test("a retry that succeeds keeps the focus in the table and its live region", async ({ page }) => {
  await openDemo(page, { failures: 1 });
  const table = page.locator("[data-distill-block=allowed-table]");
  const retry = table.getByRole("button", { name: "Retry" });
  await retry.focus();
  await page.keyboard.press("Enter");

  await expect(table.locator("tbody")).toContainText("East");
  // The CSV button's note is the other live region of the block: the table's one is the sr-only span.
  const live = table.locator("span.ds\\:sr-only[aria-live=polite]");
  await expect(live).toHaveCount(1);
  await expect(live).toHaveText("");
  await expect(live.locator("xpath=..")).toBeFocused();
});
