// Mobile smoke (M3 C3): the e2e page at a 390 px viewport. It is the home of the later mobile specs
// (collapsible sections, row detail, legends on a phone), so it lives in its own folder; the Chromium project
// picks it up through testDir "./tests", and it carries no `@cross-browser` tag (firefox / webkit skip it).
import { expect, test } from "@playwright/test";
import { e2eUrl } from "../../fixtures/samples.ts";

test.use({ viewport: { width: 390, height: 844 } });

test("a clean sample renders at 390 px, ready, without errors and without a sideways page scroll", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));

  await page.goto(e2eUrl("clean/kpi-dashboard"));
  const root = page.locator("[data-distill-root]");
  await expect(root).toHaveAttribute("data-distill-ready", "true");
  await expect(root).toHaveAttribute("data-distill-errors", "0");

  const scroll = await page.evaluate(() => ({
    inner: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(scroll.inner).toBe(390);
  expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.inner);
  expect(errors).toEqual([]);
});
