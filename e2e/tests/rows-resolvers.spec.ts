// A chart and a sortable, filterable table from one `rowsResolvers` function (m10-rc2.md 3.1), on
// screen, in slides and in print. Fixture: apps/playground/src/e2e/rows-none.tsx.
import { expect, type Locator, type Page, test } from "@playwright/test";

const CHART = '[data-distill-block="chart"]';
const TABLE = '[data-distill-block="table"]';

const calls = (page: Page) =>
  page.evaluate(() => (window as unknown as { __rowsCalls: string[] }).__rowsCalls);
const bars = (scope: Page | Locator) => scope.locator(`${CHART} path.recharts-rectangle`);
const regions = (scope: Page | Locator) => scope.locator(`${TABLE} tbody tr td:first-child`);
const ready = (page: Page) =>
  expect(page.locator("[data-distill-ready]").first()).toHaveAttribute(
    "data-distill-ready",
    "true",
  );

test("screen: one call draws the chart, and the table sorts and filters the rows", async ({
  page,
}) => {
  await page.goto("/rows-none.html");
  await ready(page);
  await expect(bars(page)).toHaveCount(3);
  await expect(regions(page)).toHaveText(["East", "West", "North"]);

  await page.locator(`${TABLE} th[aria-sort] button`, { hasText: "Sales" }).click();
  await expect(regions(page)).toHaveText(["West", "East", "North"]);

  await page.getByRole("combobox", { name: "Region" }).selectOption("West");
  await expect(regions(page)).toHaveText(["West"]);
  await expect(bars(page)).toHaveCount(1);
  expect(await calls(page)).toEqual(["screen"]);
});

test("slides: the chart and the table are drawn from one call", async ({ page }) => {
  await page.goto("/rows-none.html?mode=slides");
  await ready(page);
  const count = Number(
    await page.locator("[data-distill-slides]").getAttribute("data-distill-slides"),
  );
  const drawn = new Set<string>();
  for (let i = 0; i < count; i++) {
    await page.evaluate(
      (index) => (window as unknown as { __goToSlide(n: number): void }).__goToSlide(index),
      i,
    );
    const slide = page.locator(`[data-distill-slide="${i}"]`);
    await expect(slide).toBeVisible();
    if ((await slide.locator(CHART).count()) > 0) {
      await expect(bars(slide)).toHaveCount(3);
      drawn.add("chart");
    }
    if ((await slide.locator(TABLE).count()) > 0) {
      await expect(regions(slide)).toHaveText(["East", "West", "North"]);
      drawn.add("table");
    }
  }
  expect([...drawn].sort()).toEqual(["chart", "table"]);
  expect(await calls(page)).toEqual(["screen"]);
});

test("print: the ready mark comes with the chart and every row", async ({ page }) => {
  await page.goto("/rows-none.html?target=print");
  await ready(page);
  await page.emulateMedia({ media: "print" });
  await expect(bars(page)).toHaveCount(3);
  await expect(bars(page).first()).toBeVisible();
  await expect(regions(page)).toHaveText(["East", "West", "North"]);
  expect(await calls(page)).toEqual(["print"]);
});
