// M3 T3a, mobile: charts on a 390 px phone. The legend goes below the figure (top at wider tiers), every legend entry is a
// touch target of at least 44 px, the page does not scroll sideways, and the pie fits its block.
import { expect, test } from "@playwright/test";
import { e2eUrl } from "../../fixtures/samples.ts";

test.use({ viewport: { width: 390, height: 844 } });

const BLOCK = '[data-distill-block="pie"]';

test("pie at 390 px: legend below the figure, 44 px toggles, no sideways scroll", async ({
  page,
}) => {
  await page.goto(e2eUrl("clean/pie-chart"));
  await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-ready", "true", {
    timeout: 30_000,
  });
  await expect(page.locator(`${BLOCK} [data-distill-chart]`)).toHaveAttribute(
    "data-distill-settled",
    "success",
  );

  const plot = await page.locator(`${BLOCK} [data-distill-chart-plot]`).boundingBox();
  const legend = await page.locator(`${BLOCK} [data-distill-chart-legend]`).boundingBox();
  expect(plot).not.toBeNull();
  expect(legend).not.toBeNull();
  expect(legend!.y).toBeGreaterThanOrEqual(plot!.y + plot!.height - 1);

  for (const b of await page.locator(`${BLOCK} [data-distill-legend-item]`).all()) {
    const box = await b.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(box!.width).toBeGreaterThanOrEqual(44);
  }

  const scroll = await page.evaluate(() => ({
    inner: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.inner);
  const block = await page.locator(BLOCK).boundingBox();
  expect(plot!.x + plot!.width).toBeLessThanOrEqual(block!.x + block!.width + 1);
});

test("a tap on a legend entry at 390 px switches the slice", async ({ page }) => {
  await page.goto(e2eUrl("clean/pie-chart"));
  await expect(page.locator(`${BLOCK} [data-distill-chart]`)).toHaveAttribute(
    "data-distill-settled",
    "success",
    { timeout: 30_000 },
  );
  const first = page.locator(`${BLOCK} [data-distill-legend-item]`).first();
  const before = await page.locator(`${BLOCK} .recharts-pie-sector`).count();
  await first.click();
  await expect(first).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(`${BLOCK} .recharts-pie-sector`)).toHaveCount(before - 1);
});
