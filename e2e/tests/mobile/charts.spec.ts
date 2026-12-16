// M3 T3a, mobile: charts on a 390 px phone. The legend goes below the figure (top at wider tiers), every legend entry is a
// touch target of at least 44 px, the page does not scroll sideways, and the pie fits its block.
import { expect, type Page, test } from "@playwright/test";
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

// M3 T3b: at 390 px the annotations are numbered in the figure and their text is in a list below it.
test.describe("annotations at 390 px", () => {
  const MARKED = '[data-distill-block="marked"]';

  async function openMarked(page: Page) {
    await page.goto(e2eUrl("clean/m3-charts"));
    await expect(page.locator(`${MARKED} [data-distill-chart]`)).toHaveAttribute(
      "data-distill-settled",
      "success",
      { timeout: 30_000 },
    );
  }

  test("the marks are numbers and the list below the figure holds the text", async ({ page }) => {
    await openMarked(page);
    const marks = page.locator(`${MARKED} [data-distill-chart-annotation]`);
    await expect(marks).toHaveCount(2);
    // DOM order is the layer order of Recharts (bands before points), not the number order
    expect((await marks.allTextContents()).sort()).toEqual(["1", "2"]);

    const list = page.locator(`${MARKED} [data-distill-chart-annotations]`);
    await expect(list).toHaveCount(1);
    await expect(list.locator("li")).toHaveText(["Freight spike", "Best month"]);
    await expect(list.locator("li").first()).toHaveAttribute("value", "1");
    await expect(list).toContainText(/注釈|Annotations/);

    const plot = (await page.locator(`${MARKED} [data-distill-chart-plot]`).boundingBox())!;
    const box = (await list.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(plot.y + plot.height - 1);
  });

  test("the list does not widen the page and stays inside the block", async ({ page }) => {
    await openMarked(page);
    const scroll = await page.evaluate(() => ({
      inner: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.inner);
    const block = (await page.locator(MARKED).boundingBox())!;
    const list = (await page.locator(`${MARKED} [data-distill-chart-annotations]`).boundingBox())!;
    expect(list.x).toBeGreaterThanOrEqual(block.x - 1);
    expect(list.x + list.width).toBeLessThanOrEqual(block.x + block.width + 1);
  });

  test("switching off the series an annotation sits on renumbers the rest and shortens the list", async ({
    page,
  }) => {
    await openMarked(page);
    // The first annotation sits on the cost series (the second legend entry).
    await page.locator(`${MARKED} [data-distill-legend-item]`).nth(1).click();
    await expect(page.locator(`${MARKED} [data-distill-chart-annotations] li`)).toHaveText([
      "Best month",
    ]);
    expect(
      await page.locator(`${MARKED} [data-distill-chart-annotation]`).allTextContents(),
    ).toEqual(["1"]);
  });
});
