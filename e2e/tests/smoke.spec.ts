import { expect, test } from "@playwright/test";
import { e2eUrl } from "../fixtures/samples.ts";

test(
  "the e2e page renders a sample and reports ready",
  { tag: "@cross-browser" },
  async ({ page }) => {
    await page.goto(e2eUrl("clean/monthly-report"));
    const root = page.locator("[data-distill-root]");
    await expect(root).toHaveAttribute("data-distill-ready", "true");
    await expect(root).toHaveAttribute("data-distill-errors", "0");
  },
);
