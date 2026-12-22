// The table of contents in the print button's copy: a report prints it, a dashboard does not (m4.md 3.8).
import { expect, test } from "@playwright/test";

for (const [mode, tables] of [
  ["dashboard", 0],
  ["report", 1],
] as const) {
  test(`the print button's copy of a ${mode} has ${tables} table of contents`, async ({ page }) => {
    await page.addInitScript(() => {
      window.print = () => {
        document.body.dataset["printed"] = "true";
      };
    });
    await page.goto(`/e2e-print.html?fixture=toc-button&mode=${mode}`);
    await expect(page.locator("[data-distill-root][data-distill-ready]")).toHaveCount(1);
    await page.locator("#print-button").click();
    await expect(page.locator("body[data-printed]")).toHaveCount(1, { timeout: 30_000 });
    const copy = page.locator("[data-distill-print-portal] [data-distill-print-copy]");
    await expect(copy).toHaveCount(1);
    await expect(copy.locator("[data-distill-toc]")).toHaveCount(tables);
  });
}
