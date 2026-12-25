// Columns with `sortable: false` (m10-rc2.md §3.3), on an inline, a ref and a url dataset of one document.
// A sort the document wrote on such a column still applies, and the screen never asks a resolver for a new one.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { e2eUrl } from "../fixtures/samples.ts";

const SAMPLE = "clean/m10-sortable";

const block = (page: Page, id: string) => page.locator(`[data-distill-block="${id}"]`);
const header = (table: Locator, text: string) => table.locator("th[scope=col]", { hasText: text });
/** What the e2e page records of every resolver call (apps/playground/src/e2e/main.tsx). */
type E2eWindow = { __distill: { resolverQueries: { sort: unknown }[] } };

const sorts = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as E2eWindow).__distill.resolverQueries.map((q) => JSON.stringify(q.sort)),
  );

async function open(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(e2eUrl(SAMPLE, { rows: 20 }));
  await expect(page.locator("[data-distill-root]")).toBeVisible();
}

// WCAG rules on the block itself: the bare e2e page has no landmarks or level-one heading.
const axe = async (page: Page, id: string) =>
  (
    await new AxeBuilder({ page })
      .include(`[data-distill-block="${id}"]`)
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze()
  ).violations;

test("the header has no control, an applied sort keeps aria-sort, and no press asks for a sort", async ({
  page,
}) => {
  await open(page, 1280);
  const orders = block(page, "orders-table");
  const sales = block(page, "sales-table");
  const stock = block(page, "stock-table");
  await expect(stock.locator("tbody tr").first()).toBeVisible();

  // `defaultSort` on the column applies, and is what the resolver was asked for.
  await expect(header(orders, "注文")).toHaveAttribute("aria-sort", "descending");
  await expect(header(sales, "地域")).toHaveAttribute("aria-sort", "ascending");
  await expect(header(orders, "注文").getByRole("button")).toHaveCount(0);
  await expect(header(sales, "地域").getByRole("button")).toHaveCount(0);
  await expect(stock.locator("thead button")).toHaveCount(0);
  await expect(stock.locator("th[aria-sort]")).toHaveCount(0);
  // `groupBy` on the column still groups: one heading per region.
  await expect(sales.locator("tbody th", { hasText: "東日本" })).toHaveCount(1);
  await expect(sales.locator("tbody th", { hasText: "西日本" })).toHaveCount(1);

  const before = await sorts(page);
  expect(before.length).toBeGreaterThan(0);
  const plain = header(orders, "注文");
  await plain.click();
  for (const key of ["Enter", "Space"]) await plain.press(key);
  await expect(plain).toHaveAttribute("aria-sort", "descending");
  expect(await sorts(page)).toEqual(before);

  // Another column still sorts, and the written sort is replaced.
  await header(orders, "金額").getByRole("button").click();
  await expect(header(orders, "金額")).toHaveAttribute("aria-sort", "ascending");
  await expect(header(orders, "注文")).not.toHaveAttribute("aria-sort");
  await expect.poll(async () => (await sorts(page)).length).toBeGreaterThan(before.length);
  const asked = (await sorts(page)).slice(before.length);
  expect(asked.filter((sort) => sort.includes("orderId"))).toEqual([]);

  for (const id of ["sales-table", "orders-table", "stock-table"])
    expect(await axe(page, id), id).toEqual([]);
});

test("the card view leaves the column out of its sort choices", async ({ page }) => {
  await open(page, 390);
  const orders = block(page, "orders-table");
  const sales = block(page, "sales-table");
  const stock = block(page, "stock-table");
  await expect(stock.locator("[data-distill-card]").first()).toBeVisible();

  await expect(sales.getByRole("combobox").locator("option")).toHaveText([
    "指定なし",
    /店舗/,
    /店舗/,
    /売上/,
    /売上/,
  ]);
  await expect(orders.getByRole("combobox").locator("option")).toHaveText([
    "指定なし",
    /金額/,
    /金額/,
  ]);
  // Nothing left to sort by: no control at all.
  await expect(stock.getByRole("combobox")).toHaveCount(0);

  for (const id of ["sales-table", "orders-table", "stock-table"])
    expect(await axe(page, id), id).toEqual([]);
});
