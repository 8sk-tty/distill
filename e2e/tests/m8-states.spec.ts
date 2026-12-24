// M8 3.1 (docs/design/v1/m8.md): the loading, empty and failed states of a data block in a real browser.
//   - loading is `aria-busy` with a name that carries the block's title, until the block is drawn
//   - "filtered to 0 rows" and "no rows" read differently; `emptyMessage` replaces both
//   - a failed block is retried with the keyboard, only its own query is asked again, and it is not an alert
//   - print never offers a retry
//   - axe over the states, light and dark
// The document is built here and served to the playground's e2e page (`docUrl`).
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const ROOT = "[data-distill-root]";
const READY = `${ROOT}[data-distill-ready="true"]`;
const DOC_PATH = "/e2e-fixtures/m8-states.json";
const EMPTY = "No data";
const FILTERED = "No data matches the current filters";
const FAILED = "Could not be displayed";

const columns = [
  { key: "region", label: "Region", type: "string" },
  { key: "sales", label: "Sales", type: "number" },
];
const chartProps = { chartType: "bar", x: "region", series: [{ field: "sales" }], alt: "Sales" };

const table = (id: string, title: string, dataset: string, extra: object = {}) => ({
  id,
  type: "table",
  title,
  dataset,
  ...extra,
});
const chart = (id: string, title: string, dataset: string, extra: object = {}) => ({
  id,
  type: "chart",
  title,
  dataset,
  props: chartProps,
  ...extra,
});

function documentOf(datasets: Record<string, object>, children: object[]) {
  return {
    version: "1",
    minRenderer: "0.7.0",
    meta: { title: "States", locale: "en-US" },
    datasets,
    filters: [
      {
        id: "q",
        type: "search",
        label: "Search",
        bindings: [{ dataset: "sales", field: "region" }],
      },
    ],
    root: { id: "root", type: "grid", children },
  };
}

const inlineDoc = documentOf(
  {
    sales: { type: "inline", columns, rows: [{ region: "east", sales: 1 }] },
    none: { type: "inline", columns, rows: [] },
  },
  [
    table("filtered-table", "Orders", "sales"),
    chart("filtered-chart", "Revenue", "sales"),
    table("own-table", "Own", "sales", { emptyMessage: "No sales match" }),
    table("none-table", "Returns", "none"),
    chart("none-chart", "Refunds", "none", { emptyMessage: "Nothing recorded" }),
  ],
);

// Tables only: a chart takes no `ref` dataset (the url chart below covers the chart).
const refDoc = documentOf(
  {
    sales: { type: "ref", sourceKey: "sales", columns },
    returns: { type: "ref", sourceKey: "returns", columns },
  },
  [table("orders", "Orders", "sales"), table("returns", "Returns", "returns")],
);

const block = (page: Page, id: string) => page.locator(`[data-distill-block="${id}"]`);

async function open(page: Page, doc: object, query: Record<string, string> = {}): Promise<void> {
  await page.route(`**${DOC_PATH}`, (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify(doc) }),
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/e2e.html?${new URLSearchParams({ docUrl: DOC_PATH, rows: "20", ...query })}`);
  await expect(page.locator(ROOT)).toBeVisible();
}

async function expectAccessible(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .include(ROOT)
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    results.violations.map((v) => ({ rule: v.id, nodes: v.nodes.map((n) => n.target.join(" ")) })),
  ).toEqual([]);
}

test("loading: aria-busy with the block's title, a table skeleton of the header and 5 rows, removed when drawn", async ({
  page,
}) => {
  test.slow();
  // long enough to measure the skeleton on a busy machine
  await open(page, refDoc, { delay: "8000" });
  const orders = page.getByRole("status", { name: "Loading Orders" });
  const returns = page.getByRole("status", { name: "Loading Returns" });
  await expect(orders).toHaveAttribute("aria-busy", "true");
  await expect(returns).toHaveAttribute("aria-busy", "true");
  await expect(orders).toContainText("Loading");
  // The 44px header and 5 rows of 36px (comfortable).
  expect((await orders.boundingBox())!.height).toBe(224);
  await expect(page.locator(READY)).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(`${ROOT} [role="status"][aria-busy="true"]`)).toHaveCount(0);
});

test("empty: no rows, filtered to 0 rows and emptyMessage", async ({ page }) => {
  await open(page, inlineDoc);
  await expect(page.locator(READY)).toBeVisible();
  await expect(block(page, "none-table")).toContainText(EMPTY);
  await expect(block(page, "none-chart")).toContainText("Nothing recorded");

  await page.getByRole("searchbox", { name: "Search" }).fill("zzz");
  for (const id of ["filtered-table", "filtered-chart"]) {
    await expect(block(page, id).getByText(FILTERED, { exact: true })).toBeVisible();
  }
  await expect(block(page, "own-table")).toContainText("No sales match");
  await expect(block(page, "own-table")).not.toContainText(FILTERED);
  // The filter is not bound to this dataset.
  await expect(block(page, "none-table")).toContainText(EMPTY);
  await expect(block(page, "none-table")).not.toContainText(FILTERED);
});

test("failed: retry with the keyboard asks for that block only and is not an alert", async ({
  page,
}) => {
  await open(page, refDoc, { failResolvers: "1" });
  const orders = block(page, "orders").getByRole("button", { name: "Retry Orders" });
  const returns = block(page, "returns").getByRole("button", { name: "Retry Returns" });
  await expect(orders).toBeVisible();
  await expect(returns).toBeVisible();
  await expect(page.locator(`${ROOT} [role="alert"]`)).toHaveCount(0);

  const purposes = () =>
    page.evaluate(
      () =>
        (window as unknown as { __distill: { resolverCalls: unknown[] } }).__distill.resolverCalls
          .length,
    );
  const before = await purposes();
  await page.evaluate(() => {
    (window as unknown as { __distillHeal?: boolean }).__distillHeal = true;
  });
  await returns.focus();
  await page.keyboard.press("Enter");
  await expect(returns).toHaveCount(0);
  await expect(block(page, "returns").locator("[data-distill-table-scroller]")).toBeVisible();
  expect(await purposes()).toBe(before + 1);
  await expect(orders).toBeVisible();

  await orders.focus();
  await page.keyboard.press("Enter");
  await expect(orders).toHaveCount(0);
  await expect(block(page, "orders").locator("[data-distill-table-scroller]")).toBeVisible();
});

test("a url chart: loading, failed and retried with the keyboard", async ({ page }) => {
  const answers: (() => void)[] = [];
  let calls = 0;
  await page.route("https://data.example.test/api/sales.json", async (route) => {
    const call = ++calls;
    await new Promise<void>((resolve) => answers.push(resolve));
    await route.fulfill({
      status: call === 1 ? 500 : 200,
      headers: { "access-control-allow-origin": "*" },
      contentType: "application/json",
      body: JSON.stringify({ rows: [{ region: "east", sales: 1 }] }),
    });
  });
  await page.goto("/chart-url.html");

  const loading = page.getByRole("status", { name: "Loading Sales by region" });
  await expect(loading).toHaveAttribute("aria-busy", "true");
  await expect.poll(() => answers.length).toBe(1);
  answers[0]!();

  const retry = page.getByRole("button", { name: "Retry Sales by region" });
  await expect(retry).toBeVisible();
  await expect(loading).toHaveCount(0);
  await expect(page.locator(`${ROOT} [role="alert"]`)).toHaveCount(0);
  await expectAccessible(page);

  await retry.focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => answers.length).toBe(2);
  answers[1]!();
  await expect(retry).toHaveCount(0);
  await expect(block(page, "chart").locator("svg").first()).toBeVisible();
  expect(calls).toBe(2);
});

test("print of a failed block: the message and no retry button (target=print)", async ({
  page,
}) => {
  await open(page, refDoc, { failResolvers: "1", target: "print" });
  await expect(page.locator(READY)).toBeVisible();
  await expect(page.locator(ROOT).getByText(FAILED, { exact: true })).toHaveCount(2);
  await expect(page.locator(`${ROOT} [data-distill-retry]`)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Retry/ })).toHaveCount(0);
});

test("print of a failed block: no visible retry button under Ctrl+P", async ({ page }) => {
  await open(page, refDoc, { failResolvers: "1" });
  await expect(page.getByRole("button", { name: "Retry Orders" })).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(page.getByText(FAILED).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^Retry/ }).filter({ visible: true })).toHaveCount(
    0,
  );
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`axe, ${colorScheme}: empty, failed and loading`, async ({ page }) => {
    test.slow(); // three page loads and three axe runs
    await open(page, inlineDoc, { colorScheme });
    await page.getByRole("searchbox", { name: "Search" }).fill("zzz");
    await expect(block(page, "filtered-table")).toContainText(FILTERED);
    await expectAccessible(page);

    await page.unrouteAll();
    await open(page, refDoc, { colorScheme, failResolvers: "1" });
    await expect(page.getByRole("button", { name: "Retry Orders" })).toBeVisible();
    await expectAccessible(page);

    await page.unrouteAll();
    await open(page, refDoc, { colorScheme, delay: "20000" });
    await expect(page.getByRole("status", { name: "Loading Orders" })).toBeVisible();
    await expectAccessible(page);
  });
}

// S21 (m8.md section 5): the one sample that shifted by 0.1 or more, a repeat of a ref table on a
// narrow screen. The placeholder, the skeleton and the drawn replica are the same height.
test("a repeat of a ref table shifts the layout by less than 0.1", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.addInitScript(() => {
    const shifts: number[] = [];
    Object.assign(window, { __shifts: shifts });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as unknown as { value: number; hadRecentInput: boolean };
        if (!shift.hadRecentInput) shifts.push(shift.value);
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto("/e2e.html?sample=clean/m6-repeat-ref&delay=600&rows=1000&cursor=paged");
  await expect(page.locator(READY)).toBeVisible();
  await page.waitForTimeout(300);
  const shifts = await page.evaluate(() => (window as unknown as { __shifts: number[] }).__shifts);
  expect(shifts.reduce((sum, value) => sum + value, 0)).toBeLessThan(0.1);
});
