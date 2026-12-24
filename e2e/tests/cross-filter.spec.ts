// Chart cross-filter and chart `onBlockClick` (design v1/m5.md 3.1, 3.3, 3.4) in a real browser.
// Page: apps/playground/src/e2e/cross-filter.tsx; the last test opens the Playground itself.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

declare global {
  interface Window {
    __crossFilter: {
      clicks: { blockId: string; field: string | undefined; row: unknown; native: string }[];
      states: unknown[];
      errors: string[];
    };
    __setFilters: (filters: Record<string, unknown>) => void;
    __setSeries: (series: { field: string; label: string }[]) => void;
  }
}

// still charts: a tap or a mouse click on a bar that is still growing lands beside it
test.use({ reducedMotion: "reduce" });

const block = (page: Page, id: string) => page.locator(`[data-distill-block="${id}"]`);
const marks = (page: Page, id: string) => block(page, id).locator("[data-distill-mark]");
const mark = (page: Page, id: string, row: number) =>
  block(page, id).locator(`[data-distill-mark][data-row="${row}"]`);
const tableRows = (page: Page) => block(page, "cf-table").locator("tbody tr");
const heard = (page: Page) => page.evaluate(() => window.__crossFilter);
const live = (page: Page, id: string) =>
  block(page, id).locator("[data-distill-cross-filter-status]");

/** Opens a page and waits until it is ready: until then a chart is measured and redrawn, and its marks move. */
async function visit(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await expect(page.locator("[data-distill-ready]").first()).toHaveAttribute(
    "data-distill-ready",
    "true",
    { timeout: 15_000 },
  );
}

async function open(page: Page, query = ""): Promise<void> {
  await visit(page, `/cross-filter.html${query}`);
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
  await visit(page, "/cross-filter.html?doc=types");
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

test("two series on one column: one tab stop, each mark its own name and arrows", async ({
  page,
}) => {
  await visit(page, "/cross-filter.html?doc=twice");
  const all = marks(page, "twice");
  await expect(all).toHaveCount(4);
  const stops = block(page, "twice").locator('[data-distill-mark][tabindex="0"]');
  await expect(stops).toHaveCount(1);
  const named = (name: string) => block(page, "twice").getByRole("button", { name });
  for (const name of ["a, Sales 100", "a, Trend 100", "b, Sales 60", "b, Trend 60"])
    await expect(named(name)).toHaveCount(1);
  await named("a, Sales 100").focus();
  await page.keyboard.press("ArrowRight");
  await expect(named("b, Sales 60")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(named("b, Trend 60")).toBeFocused();
  await expect(stops).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await heard(page)).clicks.length).toBe(1);
  expect((await heard(page)).clicks[0]).toMatchObject({ blockId: "twice", field: "v" });
});

test("focus stays on its series when an update reorders the series", async ({ page }) => {
  await visit(page, "/cross-filter.html?doc=series");
  const chart = block(page, "moved");
  const named = (name: string) => chart.getByRole("button", { name, exact: true });
  await named("a, Sales 100").focus();
  await page.evaluate(() =>
    window.__setSeries([
      { field: "w", label: "Cost" },
      { field: "v", label: "Sales" },
    ]),
  );
  await expect(named("a, Sales 100")).toHaveAttribute("data-series", "1");
  await expect(named("a, Sales 100")).toBeFocused();
  await expect(chart.locator('[data-distill-mark][tabindex="0"]')).toHaveAccessibleName(
    "a, Sales 100",
  );
});

test("focus does not jump to the other series of one column", async ({ page }) => {
  await visit(page, "/cross-filter.html?doc=series");
  const chart = block(page, "moved");
  const named = (name: string) => chart.getByRole("button", { name, exact: true });
  const twice = [
    { field: "v", label: "Sales" },
    { field: "v", label: "Trend" },
  ];
  await page.evaluate((series) => window.__setSeries(series), twice);
  await named("a, Trend 100").focus();
  // `Trend` moves from index 1 to 2: no mark has both its field and its index
  await page.evaluate(
    ([sales, trend]) => window.__setSeries([sales!, { field: "w", label: "Cost" }, trend!]),
    twice,
  );
  await expect(named("a, Trend 100")).toHaveAttribute("data-series", "2");
  await expect(chart.locator("[data-distill-mark]:focus")).toHaveCount(0);
});

const SALES = { field: "v", label: "Sales" };
const TREND = { field: "v", label: "Trend" };
const COST = { field: "w", label: "Cost" };

/** The `?doc=series` chart, which `set` gives other series, waiting until the drawing has that many marks. */
async function seriesChart(page: Page) {
  await visit(page, "/cross-filter.html?doc=series");
  const chart = block(page, "moved");
  return {
    named: (name: string) => chart.getByRole("button", { name, exact: true }),
    focused: chart.locator("[data-distill-mark]:focus"),
    stop: chart.locator('[data-distill-mark][tabindex="0"]'),
    set: async (...series: { field: string; label: string }[]) => {
      await page.evaluate((next) => window.__setSeries(next), series);
      await expect(marks(page, "moved")).toHaveCount(series.length * 2);
      for (const { label } of series)
        await expect(chart.getByRole("button", { name: `a, ${label} ` })).toHaveCount(1);
    },
  };
}

test("focus is dropped when the column had two series as the mark was focused", async ({
  page,
}) => {
  const chart = await seriesChart(page);
  await chart.set(SALES, TREND);
  await chart.named("a, Sales 100").focus();
  // one series is left on the column, but it is the other one
  await chart.set(COST, TREND);
  await expect(chart.focused).toHaveCount(0);
});

test("a series that joins the focused column ends the fallback by column", async ({ page }) => {
  const chart = await seriesChart(page);
  await chart.named("a, Sales 100").focus();
  await chart.set(SALES, TREND);
  await expect(chart.named("a, Sales 100")).toBeFocused();
  await chart.set(COST, TREND);
  await expect(chart.focused).toHaveCount(0);
});

test("a series left alone on the focused column is followed when it moves", async ({ page }) => {
  const chart = await seriesChart(page);
  await chart.set(SALES, TREND);
  await chart.named("a, Sales 100").focus();
  await chart.set(SALES);
  await expect(chart.named("a, Sales 100")).toBeFocused();
  await chart.set(COST, SALES);
  await expect(chart.named("a, Sales 100")).toBeFocused();
});

test("the chart keeps a tab stop when the mark cannot take the focus back", async ({ page }) => {
  const chart = await seriesChart(page);
  await chart.set(COST, SALES);
  await chart.named("a, Sales 100").focus();
  // the marks `Sales` moves to cannot be focused, as in a hidden panel; the old id is gone
  await page.addStyleTag({ content: '[data-distill-mark^="v:0:"] { visibility: hidden }' });
  await page.evaluate((next) => window.__setSeries(next), [SALES]);
  await expect(block(page, "moved").locator("[data-distill-mark]")).toHaveCount(2);
  await expect(chart.stop).toHaveCount(1);
});

test.describe("touch on two series of one column", () => {
  test.use({ hasTouch: true });

  test("a tap on the other series' mark is a first tap", async ({ page }) => {
    await visit(page, "/cross-filter.html?doc=twice");
    const named = (name: string) => block(page, "twice").getByRole("button", { name });
    await named("a, Sales 100").tap({ position: { x: 4, y: 40 } });
    await named("a, Trend 100").tap();
    expect((await heard(page)).clicks).toHaveLength(0);
    await named("a, Trend 100").tap();
    await expect.poll(async () => (await heard(page)).clicks.length).toBe(1);
  });
});

test("controlled state: only onStateChange is called", async ({ page }) => {
  await open(page, "?state=controlled");
  await mark(page, "cf-region", 0).click();
  await expect.poll(async () => (await heard(page)).states.length).toBe(1);
  await expect(tableRows(page)).toHaveCount(5);
  await expect(mark(page, "cf-region", 0)).toHaveAttribute("aria-pressed", "false");
  await expect(live(page, "cf-region")).toHaveText("");
});

/** The middle of a mark, clicked with the mouse: whatever lies on top there gets the click. */
async function clickAt(page: Page, id: string, row: number, offset = 0): Promise<void> {
  // a redraw can replace the mark between two looks at it
  let box = null as Awaited<ReturnType<Locator["boundingBox"]>>;
  await expect.poll(async () => (box = await mark(page, id, row).boundingBox())).not.toBeNull();
  await page.mouse.click(box!.x + box!.width / 2 + offset, box!.y + box!.height / 2);
}
const clickedRow = async (page: Page) => (await heard(page)).clicks.at(-1)?.row;

test("a click on a dot of a dense line selects that dot, not a neighbour", async ({ page }) => {
  await visit(page, "/cross-filter.html?doc=dense");
  await expect(marks(page, "dense-line")).toHaveCount(200);
  for (const row of [0, 57, 58, 199]) {
    await clickAt(page, "dense-line", row);
    await expect.poll(() => clickedRow(page), `row ${row}`).toMatchObject({ name: `p${row}` });
    await expect(mark(page, "dense-line", row)).toBeFocused();
  }
});

// the colorblind preset draws a marker on every 10th point only, here less than 3.5 px apart
test("a click on an unmarked point of a dense line with markers selects it", async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 900 });
  await visit(page, "/cross-filter.html?doc=dense&palette=colorblind");
  await expect(marks(page, "dense-line")).toHaveCount(200);
  await expect(block(page, "dense-line").locator(".recharts-symbols").first()).toBeAttached();
  // closer than a marker's radius: the marker covers the centre of its neighbour
  const gap = (await centre(page, "dense-line", 2)).x - (await centre(page, "dense-line", 0)).x;
  expect(gap / 2).toBeLessThan(3.5);
  // next to the markers of 0 and 60; then next to the marker that the selection of 57 has added
  for (const row of [1, 59, 57, 58, 56]) {
    await clickAt(page, "dense-line", row);
    await expect.poll(() => clickedRow(page), `row ${row}`).toMatchObject({ name: `p${row}` });
    await expect(mark(page, "dense-line", row)).toBeFocused();
  }
});

test("a click in a dense scatter selects the nearest point, 24 px around a lone one", async ({
  page,
}) => {
  await visit(page, "/cross-filter.html?doc=dense");
  await expect(marks(page, "dense-scatter")).toHaveCount(12);
  await block(page, "dense-scatter").scrollIntoViewIfNeeded();
  for (const row of [2, 6, 11]) {
    await clickAt(page, "dense-scatter", row);
    const x = 500 + (row - 2) * 8;
    await expect.poll(() => clickedRow(page), `row ${row}`).toMatchObject({ x });
  }
  await clickAt(page, "dense-scatter", 0, 10);
  await expect.poll(() => clickedRow(page)).toMatchObject({ x: 0, y: 0 });
});

test("a dense scatter's tooltip describes the point a click selects", async ({ page }) => {
  await visit(page, "/cross-filter.html?doc=dense");
  await expect(marks(page, "dense-scatter")).toHaveCount(12);
  await block(page, "dense-scatter").scrollIntoViewIfNeeded();
  const tooltip = block(page, "dense-scatter").locator(".recharts-tooltip-wrapper");
  // each of these points lies under the target of the one drawn after it
  for (const row of [2, 6, 9]) {
    const at = await centre(page, "dense-scatter", row);
    await page.mouse.move(at.x, at.y);
    await expect(tooltip, `row ${row}`).toContainText(String(500 + (row - 2) * 8));
  }
});

/** The centre of a mark's box on the page. */
async function centre(page: Page, id: string, row: number): Promise<{ x: number; y: number }> {
  // a redraw can replace the mark between two looks at it
  let box = null as Awaited<ReturnType<Locator["boundingBox"]>>;
  await expect.poll(async () => (box = await mark(page, id, row).boundingBox())).not.toBeNull();
  box = box!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test("a click inside one bubble selects it, though a small neighbour's centre is nearer", async ({
  page,
}) => {
  const bubbles = async (query = "") => {
    await visit(page, `/cross-filter.html?doc=dense${query}`);
    await block(page, "bubbles").scrollIntoViewIfNeeded();
    await expect(marks(page, "bubbles")).toHaveCount(4);
  };
  await bubbles();
  const unit = ((await centre(page, "bubbles", 1)).x - (await centre(page, "bubbles", 0)).x) / 1000;
  // the same chart again, the small bubble's centre 18 px from the big one's
  await bubbles(`&dx=${18 / unit}`);
  const big = await centre(page, "bubbles", 2);
  // inside the radius of 16 px, 7 px from the small one's centre
  await page.mouse.click(big.x + 11, big.y);
  await expect.poll(() => clickedRow(page)).toMatchObject({ size: 100 });
  // on the small bubble alone, its own
  await page.mouse.click(big.x + 20, big.y);
  await expect.poll(() => clickedRow(page)).toMatchObject({ size: 1 });
});

test("a click near the end of a negative stack selects the segment that is there", async ({
  page,
}) => {
  await visit(page, "/cross-filter.html?doc=dense");
  await block(page, "losses").scrollIntoViewIfNeeded();
  await expect(marks(page, "losses")).toHaveCount(4);
  const segment = block(page, "losses").locator('[data-field="a"][data-row="0"] path');
  await expect(segment).toBeVisible();
  const a = (await segment.boundingBox())!;
  const x = a.x + a.width / 2;
  const clickedField = async () => (await heard(page)).clicks.at(-1)?.field;
  await page.mouse.click(x, a.y + a.height - 3);
  await expect.poll(clickedField).toBe("a");
  // the thin segment still has its taller target, below the stack
  await page.mouse.click(x, a.y + a.height + 5);
  await expect.poll(clickedField).toBe("b");
});

test("keys with alt, ctrl or meta are left to the browser", async ({ page }) => {
  await open(page);
  await mark(page, "cf-region", 0).focus();
  for (const key of ["Alt+ArrowRight", "Control+ArrowRight", "Meta+ArrowRight"])
    await page.keyboard.press(key);
  await expect(mark(page, "cf-region", 0)).toBeFocused();
  for (const key of ["Alt+Enter", "Control+Enter", "Meta+Enter"]) await page.keyboard.press(key);
  expect((await heard(page)).clicks).toHaveLength(0);
  expect((await heard(page)).states).toHaveLength(0);
});

test("focus comes back to the same datum only, not to the same row number", async ({ page }) => {
  const filter = (filters: Record<string, unknown>) =>
    page.evaluate((f) => window.__setFilters(f), filters);
  await open(page, "?state=held");
  // West, product A: the third row of five
  await mark(page, "cf-region", 2).focus();
  await filter({ product: "B" });
  await expect(marks(page, "cf-region")).toHaveCount(2);
  await page.waitForTimeout(200);
  await expect(block(page, "cf-region").locator("[data-distill-mark]:focus")).toHaveCount(0);
  // of the three rows of product A, West is the second
  await filter({ product: "A" });
  await expect(marks(page, "cf-region")).toHaveCount(3);
  await expect(mark(page, "cf-region", 1)).toBeFocused();
});

test("the header slot wraps a chart once, and the section keeps its name", async ({ page }) => {
  for (const slots of ["shown", "throw"]) {
    await visit(page, `/cross-filter.html?doc=types&slots=${slots}`);
    await expect(marks(page, "pie")).toHaveCount(2);
    await expect(block(page, "pie").getByRole("region", { name: "pie" }), slots).toBeVisible();
  }
  await visit(page, "/cross-filter.html?doc=types&slots=shown");
  await expect(block(page, "pie").getByTestId("slot-header")).toHaveCount(1);
});

test("reference lines, annotations and their labels take no pointer", async ({ page }) => {
  await visit(page, "/cross-filter.html?doc=dense");
  const events = (selector: string) =>
    block(page, "notes")
      .or(block(page, "steps"))
      .locator(selector)
      .evaluateAll((all) => all.map((el) => getComputedStyle(el).pointerEvents));
  for (const [selector, count] of [
    [".recharts-reference-line line", 3],
    [".recharts-label", 2],
    ["[data-distill-chart-annotation]", 3],
  ] as const) {
    await expect.poll(async () => (await events(selector)).length, selector).toBe(count);
    expect(await events(selector), selector).toEqual(Array(count).fill("none"));
  }
});

test("a click on a pie slice focuses the mark, not the path inside it", async ({ page }) => {
  await visit(page, "/cross-filter.html?doc=types");
  await mark(page, "pie", 0).click();
  // the element that has focus itself: `toBeFocused` also passes for one that holds it inside
  const role = await page.evaluate(() => document.activeElement?.getAttribute("role"));
  expect(role).toBe("button");
  await page.keyboard.press("ArrowRight");
  await expect(mark(page, "pie", 1)).toBeFocused();
});

test("a removed mark does not take focus back after the user moved on", async ({ page }) => {
  const filter = (filters: Record<string, unknown>) =>
    page.evaluate((f) => window.__setFilters(f), filters);
  await open(page, "?state=held");
  for (const leave of [
    () => page.mouse.click(2, 2),
    () => block(page, "cf-product").locator('[data-distill-mark][tabindex="0"]').focus(),
  ]) {
    await mark(page, "cf-region", 4).focus();
    await filter({ product: "B" });
    await expect(marks(page, "cf-region")).toHaveCount(2);
    await leave();
    await page.evaluate(() => (document.activeElement as HTMLElement | SVGElement).blur());
    await filter({});
    await expect(marks(page, "cf-region")).toHaveCount(5);
    await page.waitForTimeout(200);
    await expect(mark(page, "cf-region", 4)).not.toBeFocused();
  }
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
  await visit(page, "/cross-filter.html?doc=types");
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
  await visit(page, "/cross-filter.html?doc=types&slots=shown");
  await expect(block(page, "pie").getByTestId("slot-header")).toContainText("pie");
  await expect(block(page, "empty").getByTestId("slot-empty")).toBeVisible();
});

test("a throwing slot falls back to the chart's own display", async ({ page }) => {
  await visit(page, "/cross-filter.html?doc=types&slots=throw");
  await expect(block(page, "pie").getByRole("heading", { name: "pie" })).toBeVisible();
  await expect(marks(page, "pie")).toHaveCount(2);
  await expect(block(page, "empty").getByRole("heading", { name: "empty" })).toBeVisible();
  await expect(block(page, "empty").locator("section > p")).toBeVisible();
  await expect.poll(async () => (await heard(page)).errors).toContain("render");
});

test("a print tree has no operable mark and tells the host nothing", async ({ page }) => {
  await visit(page, "/cross-filter.html?target=print");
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
  await visit(page, "/cross-filter.html?doc=types");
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

  test("a tap elsewhere or new rows in between: the next tap is a first tap again", async ({
    page,
  }) => {
    await open(page, "?state=held");
    const tap = () => mark(page, "cf-region", 0).tap();
    await tap();
    await page.touchscreen.tap(2, 2);
    await tap();
    expect((await heard(page)).clicks).toHaveLength(0);
    await page.evaluate(() => window.__setFilters({ product: "B" }));
    await expect(marks(page, "cf-region")).toHaveCount(2);
    await tap();
    expect((await heard(page)).clicks).toHaveLength(0);
    await tap();
    await expect.poll(async () => (await heard(page)).clicks.length).toBe(1);
  });

  test("in a dense scatter the first tap shows the point the second one writes", async ({
    page,
  }) => {
    await visit(page, "/cross-filter.html?doc=dense");
    await expect(marks(page, "dense-scatter")).toHaveCount(12);
    await block(page, "dense-scatter").scrollIntoViewIfNeeded();
    const at = await centre(page, "dense-scatter", 2);
    await page.touchscreen.tap(at.x, at.y);
    await expect(block(page, "dense-scatter").locator(".recharts-tooltip-wrapper")).toContainText(
      "500",
    );
    await page.touchscreen.tap(at.x, at.y);
    await expect.poll(() => clickedRow(page)).toMatchObject({ x: 500 });
  });
});

test("Playground: the url sample's generated rows match its filter, so a bar click filters", async ({
  page,
}) => {
  await visit(page, "/?sample=clean/m5-url-dataset");
  await expect(marks(page, "url-chart")).toHaveCount(12);
  await expect(block(page, "url-inline").locator("tbody tr")).toHaveCount(5);
  await mark(page, "url-chart", 0).click();
  await expect(block(page, "url-inline").locator("tbody tr")).toHaveCount(2);
  await expect(mark(page, "url-chart", 1)).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("renderer-diagnostic")).toHaveCount(0);
});
