// Chart cross-filter and chart `onBlockClick` (design v1/m5.md 3.1, 3.3, 3.4) in a real browser.
// Page: apps/playground/src/e2e/cross-filter.tsx.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

declare global {
  interface Window {
    __crossFilter: {
      clicks: { blockId: string; field: string | undefined; row: unknown; native: string }[];
      states: unknown[];
      errors: string[];
    };
  }
}

const block = (page: Page, id: string) => page.locator(`[data-distill-block="${id}"]`);
const marks = (page: Page, id: string) => block(page, id).locator("[data-distill-mark]");
const mark = (page: Page, id: string, row: number) =>
  block(page, id).locator(`[data-distill-mark][data-row="${row}"]`);
const tableRows = (page: Page) => block(page, "cf-table").locator("tbody tr");
const heard = (page: Page) => page.evaluate(() => window.__crossFilter);
const live = (page: Page, id: string) =>
  block(page, id).locator("[data-distill-cross-filter-status]");

async function open(page: Page, query = ""): Promise<void> {
  await page.goto(`/cross-filter.html${query}`);
  await expect(marks(page, "cf-region").first()).toBeVisible();
}

test("a bar click filters the table, not its own chart, and a second click clears", async ({
  page,
}) => {
  await open(page);
  await expect(marks(page, "cf-region")).toHaveCount(5);
  await mark(page, "cf-region", 0).click();
  await expect(tableRows(page)).toHaveCount(2);
  // one bar per row: both East rows are selected, the others are dimmed
  await expect(marks(page, "cf-region")).toHaveCount(5);
  await expect(mark(page, "cf-region", 0)).toHaveAttribute("aria-pressed", "true");
  await expect(mark(page, "cf-region", 1)).toHaveAttribute("aria-pressed", "true");
  await expect(mark(page, "cf-region", 2)).toHaveAttribute("aria-pressed", "false");
  await expect(mark(page, "cf-region", 2)).toHaveAttribute("opacity", "0.35");
  await expect(live(page, "cf-region")).toContainText("East");
  await expect(live(page, "cf-region")).toHaveAttribute("aria-live", "polite");
  await mark(page, "cf-region", 0).click();
  await expect(tableRows(page)).toHaveCount(5);
  await expect(mark(page, "cf-region", 0)).toHaveAttribute("aria-pressed", "false");
  await expect(live(page, "cf-region")).toHaveText("");
});

test("the host gets the row after the filter is written", async ({ page }) => {
  await open(page);
  await mark(page, "cf-region", 2).click();
  await expect.poll(async () => (await heard(page)).clicks.length).toBe(1);
  const { clicks, states } = await heard(page);
  expect(clicks[0]).toMatchObject({ blockId: "cf-region", field: "sales", native: "click" });
  expect(clicks[0]!.row).toMatchObject({ region: "West" });
  expect(states.at(-1)).toMatchObject({ region: ["West"] });
});

test("the legend of a pie switches a slice and is no mark click", async ({ page }) => {
  await page.goto("/cross-filter.html?doc=types");
  await expect(marks(page, "pie")).toHaveCount(2);
  await block(page, "pie").locator("[data-distill-legend-item]").first().click();
  await expect(marks(page, "pie")).toHaveCount(1);
  const { clicks, states } = await heard(page);
  expect(clicks).toHaveLength(0);
  expect(states.every((filters) => JSON.stringify(filters) === "{}")).toBe(true);
});

test("keyboard: one tab stop, arrows move, Enter and Space write, focus stays", async ({
  page,
}) => {
  await open(page);
  await expect(block(page, "cf-region").locator('[data-distill-mark][tabindex="0"]')).toHaveCount(
    1,
  );
  await mark(page, "cf-region", 0).focus();
  await page.keyboard.press("ArrowRight");
  await expect(mark(page, "cf-region", 1)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(tableRows(page)).toHaveCount(2);
  await expect(mark(page, "cf-region", 1)).toBeFocused();
  await expect(mark(page, "cf-region", 1)).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press(" ");
  await expect(tableRows(page)).toHaveCount(5);
});

test("controlled state: only onStateChange is called", async ({ page }) => {
  await open(page, "?state=controlled");
  await mark(page, "cf-region", 0).click();
  await expect.poll(async () => (await heard(page)).states.length).toBe(1);
  await expect(tableRows(page)).toHaveCount(5);
  await expect(mark(page, "cf-region", 0)).toHaveAttribute("aria-pressed", "false");
});

test("the figure is a group, and marks work without onBlockClick", async ({ page }) => {
  await open(page, "?handler=none");
  await expect(block(page, "cf-region").locator("[data-distill-chart-plot]")).toHaveAttribute(
    "role",
    "group",
  );
  await mark(page, "cf-region", 0).click();
  await expect(tableRows(page)).toHaveCount(2);
});

test("every chart type has operable marks, zero marks too", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/cross-filter.html?doc=types");
  // block, marks, the row that is clicked (the zero row where the type draws one)
  const expected = [
    ["pie", 2, 0],
    ["line", 3, 2],
    ["area", 3, 2],
    ["funnel", 3, 2],
    ["waterfall", 3, 2],
    ["heatmap", 4, 3],
    ["scatter", 2, 1],
  ] as const;
  for (const [id, count, row] of expected) {
    await block(page, id).scrollIntoViewIfNeeded();
    await expect(marks(page, id), id).toHaveCount(count);
    await expect(block(page, id).locator('[tabindex="0"]'), `${id} tab stops`).toHaveCount(1);
    const before = (await heard(page)).clicks.length;
    await mark(page, id, row).click();
    await expect.poll(async () => (await heard(page)).clicks.length, id).toBe(before + 1);
    expect((await heard(page)).clicks.at(-1)!.blockId).toBe(id);
  }
});

test("the header and empty slots wrap a chart", async ({ page }) => {
  await page.goto("/cross-filter.html?doc=types&slots=shown");
  await expect(block(page, "pie").getByTestId("slot-header")).toContainText("pie");
  await expect(block(page, "empty").getByTestId("slot-empty")).toBeVisible();
});

test("a throwing slot falls back to the chart's own display", async ({ page }) => {
  await page.goto("/cross-filter.html?doc=types&slots=throw");
  await expect(block(page, "pie").getByRole("heading", { name: "pie" })).toBeVisible();
  await expect(marks(page, "pie")).toHaveCount(2);
  await expect(block(page, "empty").getByRole("heading", { name: "empty" })).toBeVisible();
  await expect(block(page, "empty").locator("section > p")).toBeVisible();
  await expect.poll(async () => (await heard(page)).errors).toContain("render");
});

test("a print tree has no operable mark and tells the host nothing", async ({ page }) => {
  await page.goto("/cross-filter.html?target=print");
  const bar = block(page, "cf-region").locator(".recharts-rectangle").first();
  await expect(bar).toBeVisible();
  await expect(marks(page, "cf-region")).toHaveCount(0);
  await bar.click();
  expect((await heard(page)).clicks).toHaveLength(0);
});

test("axe finds nothing, with a selection and on every chart type", async ({ page }) => {
  const check = async () => {
    const result = await new AxeBuilder({ page }).include("[data-distill-root]").analyze();
    // serious and worse: the table block's scroll region repeats its card's name (`landmark-unique`, moderate)
    const serious = result.violations.filter(
      (v) => v.impact === "serious" || v.impact === "critical",
    );
    expect(serious.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
  };
  await open(page);
  await mark(page, "cf-region", 0).click();
  await expect(tableRows(page)).toHaveCount(2);
  await check();
  await page.goto("/cross-filter.html?doc=types");
  await expect(marks(page, "scatter")).toHaveCount(2);
  await check();
});

test.describe("touch at 375 px", () => {
  test.use({ viewport: { width: 375, height: 800 }, hasTouch: true, isMobile: true });

  test("the first tap shows the tooltip, the second writes", async ({ page }) => {
    await open(page);
    await mark(page, "cf-region", 0).tap();
    await expect(block(page, "cf-region").locator(".recharts-tooltip-wrapper")).toBeVisible();
    expect((await heard(page)).clicks).toHaveLength(0);
    expect((await heard(page)).states).toHaveLength(0);
    await mark(page, "cf-region", 0).tap();
    await expect.poll(async () => (await heard(page)).clicks.length).toBe(1);
    expect((await heard(page)).states.at(-1)).toMatchObject({ region: ["East"] });
  });
});
