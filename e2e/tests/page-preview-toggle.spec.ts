// `pagePreview` changed after the report is ready: the root's readiness covers the preview's copy of the document.
import { expect, test, type Page } from "@playwright/test";

declare global {
  interface Window {
    /** `apps/playground/src/e2e/preview-toggle.tsx`. */
    previewToggle: { set(on: boolean): void; ready: { errors: number }[]; pageSizes: number[] };
  }
}

const ready = (page: Page) => page.evaluate(() => window.previewToggle.ready);
const set = (page: Page, on: boolean) =>
  page.evaluate((value) => window.previewToggle.set(value), on);

test("turning the preview on waits for the copy and counts its errors, off drops them", async ({
  page,
}) => {
  const root = page.locator("[data-distill-root]");
  await page.goto("/preview-toggle.html");
  await expect(root).toHaveAttribute("data-distill-errors", "0");
  expect(await ready(page)).toEqual([{ errors: 0 }]);

  await set(page, true);
  // Only the copy reads past the first page, so only the copy meets the error.
  await expect(root).toHaveAttribute("data-distill-errors", "1");
  await expect(root).toHaveAttribute("data-distill-ready", "true");
  expect(await ready(page)).toEqual([{ errors: 0 }, { errors: 1 }]);
  await expect(page.locator("[data-distill-preview-paper]").first()).toBeVisible();
  // The table has the default maxRows (500); a report asks for pages of 100, its preview too (m5.md 3.5).
  const pageSizes = await page.evaluate(() => window.previewToggle.pageSizes);
  expect(pageSizes.length).toBeGreaterThan(1);
  expect([...new Set(pageSizes)]).toEqual([100]);

  await set(page, false);
  await expect(root).toHaveAttribute("data-distill-errors", "0");
  expect(await ready(page)).toEqual([{ errors: 0 }, { errors: 1 }, { errors: 0 }]);
});
