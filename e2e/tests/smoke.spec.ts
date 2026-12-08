import { expect, test } from "@playwright/test";
import { playgroundUrl } from "../fixtures/samples.ts";

test("the playground renders a sample and reports ready", async ({ page }) => {
  await page.goto(playgroundUrl("clean/monthly-report"));
  const root = page.locator("[data-distill-root]");
  await expect(root).toHaveAttribute("data-distill-ready", "true");
  await expect(root).toHaveAttribute("data-distill-errors", "0");
});
