// A chart and a table on `url` datasets (m5.md 3.6): the retry of a failed chart with the keyboard only
// (and what keeps the focus there across a window blur),
// and slides whose url is not in `allowedUrls`. Fixture: apps/playground/src/e2e/chart-url.tsx.
import { expect, type Page, test } from "@playwright/test";

const API = "https://data.example.test/api/**";
const CHART = '[data-distill-block="chart"]';
const ROWS = [
  { region: "East", sales: 120 },
  { region: "West", sales: 95 },
];

/** Answers the calls of `urlHandler`: each waits for `release()` and takes the next status. */
async function api(page: Page, statuses: number[], rows = ROWS) {
  const waiting: (() => void)[] = [];
  const requests: string[] = [];
  await page.route(API, async (route) => {
    requests.push(route.request().url());
    const status = statuses.shift() ?? 200;
    await new Promise<void>((resolve) => waiting.push(resolve));
    await route.fulfill({
      status,
      headers: { "access-control-allow-origin": "*" },
      json: status === 200 ? { rows } : {},
    });
  });
  return {
    requests,
    async release() {
      await expect.poll(() => waiting.length).toBeGreaterThan(0);
      waiting.shift()!();
    },
  };
}

/**
 * Presses Tab until the button has the focus. Safari on macOS moves to buttons with Option+Tab
 * unless the user turned on Tab for every control, and Playwright's WebKit keeps that default.
 */
async function tabTo(page: Page, name: string) {
  const webkit = page.context().browser()?.browserType().name() === "webkit";
  const key = webkit && process.platform === "darwin" ? "Alt+Tab" : "Tab";
  const button = page.locator(CHART).getByRole("button", { name });
  await expect(button).toBeVisible();
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press(key);
    if (await button.evaluate((el) => el === document.activeElement)) return;
  }
  await expect(button).toBeFocused();
}

for (const [name, query, label] of [
  ["the default fallback", "", "Retry"],
  ["a blockError slot", "?slot=error", "Ask again"],
] as const) {
  test(`${name}: a failed chart is retried with the keyboard until it is drawn @cross-browser`, async ({
    page,
  }) => {
    const calls = await api(page, [500, 500, 200]);
    await page.goto(`/chart-url.html${query}`);
    const block = page.locator(CHART);
    const chart = block.locator("[data-distill-chart]");
    const live = block.locator("span.ds\\:sr-only[aria-live=polite]");
    await calls.release();

    await tabTo(page, label);
    await page.keyboard.press("Enter");
    await expect(block.getByRole("button", { name: label })).toHaveCount(0);
    await expect(chart).toBeFocused();
    await expect(live).toHaveText("Loading");

    // it fails again: the button is back and the keyboard reaches it
    await calls.release();
    await expect(live).toHaveText("Could not be displayed");
    await tabTo(page, label);
    await page.keyboard.press("Enter");
    await expect(chart).toBeFocused();
    await calls.release();

    await expect(block.locator("path.recharts-rectangle").first()).toBeVisible();
    await expect(live).toHaveText("");
    await expect(chart).toBeFocused();
    expect(calls.requests).toHaveLength(3);
  });
}

test("a window blur during a retry keeps the focus on the chart; a real focus move ends it @cross-browser", async ({
  page,
}) => {
  const calls = await api(page, [500, 500]);
  await page.goto("/chart-url.html");
  const chart = page.locator(`${CHART} [data-distill-chart]`);
  await calls.release();
  await tabTo(page, "Retry");
  await page.keyboard.press("Enter");
  await expect(chart).toBeFocused();

  // Playwright cannot switch windows in headless mode: the event a window blur sends to the focused
  // element is dispatched while the root stays the active element.
  await chart.evaluate((el) => el.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
  await expect(chart).toHaveAttribute("tabindex", "-1");
  await expect(chart).toBeFocused();

  await calls.release();
  await expect(page.locator(CHART).getByRole("button", { name: "Retry" })).toBeVisible();
  await page.mouse.click(1, 1);
  await expect(chart).not.toBeFocused();
  await expect(chart).not.toHaveAttribute("tabindex");
});

test("slides: a chart that moves to a later slide after its retry leaves the focus in the deck", async ({
  page,
}) => {
  const rows = Array.from({ length: 30 }, (_, i) => ({ region: `R${i}`, sales: i + 1 }));
  const calls = await api(page, [500], rows);
  await page.goto("/chart-url.html?mode=slides");
  await calls.release();
  const deck = page.locator("[data-distill-slides]");
  const retry = page.locator(CHART).getByRole("button", { name: "Retry" });
  // the chart follows the failed table, on the second slide
  await expect(page.locator("[data-distill-ready]").first()).toHaveAttribute(
    "data-distill-ready",
    "true",
  );
  const slide = () => page.locator("[data-distill-slide]").getAttribute("data-distill-slide");
  await page.evaluate(() => (window as unknown as { __goToSlide(n: number): void }).__goToSlide(1));
  await expect(retry).toBeVisible();
  const from = await slide();
  const before = await deck.getAttribute("data-distill-slides");

  await tabTo(page, "Retry");
  await page.keyboard.press("Enter");
  await calls.release();
  await expect(deck).not.toHaveAttribute("data-distill-slides", before!);
  await expect(page.locator(CHART)).toHaveCount(0);
  expect(await slide()).toBe(from);

  const inDeck = () => deck.evaluate((el) => el.contains(el.ownerDocument.activeElement));
  await expect.poll(inDeck).toBe(true);
  const at = await slide();
  await page.keyboard.press("ArrowRight");
  await expect.poll(slide).not.toBe(at);
});

test("slides with a refused url: the fallbacks are drawn, nothing is asked and nothing retries", async ({
  page,
}) => {
  const calls = await api(page, []);
  await page.goto("/chart-url.html?mode=slides&allowed=none");
  await expect(page.locator("[data-distill-ready]").first()).toHaveAttribute(
    "data-distill-ready",
    "true",
  );
  const count = Number(
    await page.locator("[data-distill-slides]").getAttribute("data-distill-slides"),
  );
  expect(count).toBeGreaterThan(0);
  const drawn = new Set<string>();
  for (let i = 0; i < count; i++) {
    await page.evaluate(
      (index) => (window as unknown as { __goToSlide(n: number): void }).__goToSlide(index),
      i,
    );
    const slide = page.locator(`[data-distill-slide="${i}"]`);
    await expect(slide).toBeVisible();
    for (const id of ["table", "chart"]) {
      const block = slide.locator(`[data-distill-block="${id}"]`);
      if ((await block.count()) === 0) continue;
      await expect(block.locator('[data-fallback="data-error"]')).toBeVisible();
      drawn.add(id);
    }
    await expect(slide.getByRole("button", { name: "Retry" })).toHaveCount(0);
  }
  expect([...drawn].sort()).toEqual(["chart", "table"]);
  expect(calls.requests).toEqual([]);
});

test("a custom block without `async` holds the ready mark until its rows are in", async ({
  page,
}) => {
  let release!: () => void;
  const released = new Promise<void>((done) => (release = done));
  await page.route("https://data.example.test/api/**", async (route) => {
    await released;
    await route.fulfill({
      json: { rows: [{ region: "East", sales: 10 }] },
      headers: { "access-control-allow-origin": "*" },
    });
  });
  await page.goto("/chart-url.html?custom=1");
  await expect(page.getByTestId("rows")).toHaveText("loading 0");
  // Time enough for the commits and frames that would settle the block.
  await page.waitForTimeout(1000);
  await expect(page.locator("[data-distill-ready]")).toHaveCount(0);
  release();
  await expect(page.getByTestId("rows")).toHaveText("ready 1");
  await expect(page.locator("[data-distill-ready]")).toHaveAttribute("data-distill-ready", "true");
});
