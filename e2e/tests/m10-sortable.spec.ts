// Columns with `sortable: false` (m10-rc2.md §3.3), on an inline, a ref and a url dataset of one document.
// A sort the document wrote on such a column still applies, and the screen never asks a resolver for a new one.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { e2eUrl, SAMPLES_DIR } from "../fixtures/samples.ts";

const SAMPLE = "clean/m10-sortable";

const block = (page: Page, id: string) => page.locator(`[data-distill-block="${id}"]`);
const header = (table: Locator, text: string) => table.locator("th[scope=col]", { hasText: text });
/** What the e2e page records of every resolver call (apps/playground/src/e2e/main.tsx). */
type E2eWindow = { __distill: { resolverQueries: { sort: unknown }[] } };

const sorts = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as E2eWindow).__distill.resolverQueries.map((q) => JSON.stringify(q.sort)),
  );

/** Removes the sort that the document wrote on the orders table. */
function leaveUnsorted(doc: unknown): void {
  let removed = 0;
  JSON.stringify(doc, (_key, value) => {
    if (value?.id === "orders-table") {
      delete value.props.defaultSort;
      removed += 1;
    }
    return value;
  });
  expect(removed).toBe(1);
}

/** Passes another document to the mounted Renderer. */
const showDocument = (page: Page, doc: unknown) =>
  page.evaluate((next) => {
    (
      window as unknown as { __distill: { showDocument(doc: unknown): void } }
    ).__distill.showDocument(next);
  }, doc);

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

const arrowOf = (heading: Locator) => heading.locator('span[aria-hidden="true"]');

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
  // The applied sort still shows its direction; a heading without one has no arrow and no room kept for it.
  await expect(arrowOf(header(sales, "地域"))).toHaveText("↑");
  await expect(arrowOf(header(orders, "注文"))).toHaveText("↓");
  await expect(arrowOf(header(stock, "品番"))).toHaveCount(0);
  // `groupBy` on the column still groups: one heading per region.
  await expect(sales.locator("tbody th", { hasText: "イースト" })).toHaveCount(1);
  await expect(sales.locator("tbody th", { hasText: "ウエスト" })).toHaveCount(1);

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
  await expect(arrowOf(header(orders, "注文"))).toHaveCount(0);
  await expect.poll(async () => (await sorts(page)).length).toBeGreaterThan(before.length);
  const asked = (await sorts(page)).slice(before.length);
  expect(asked.filter((sort) => sort.includes("orderId"))).toEqual([]);

  for (const id of ["sales-table", "orders-table", "stock-table"])
    expect(await axe(page, id), id).toEqual([]);
});

// A label this long is cut on a slide, so it is not in the sample: the spec serves its own copy of the document.
test("a long label of a sorted column is cut beside the arrow, which stays whole", async ({
  page,
}) => {
  const doc = JSON.parse(readFileSync(join(SAMPLES_DIR, `${SAMPLE}.json`), "utf8"));
  doc.datasets.orders.columns[0].label =
    "注文番号（基幹システムが採番した番号で、移行前の古い形式の番号には末尾に枝番が付きます）";
  await page.route("**/long-label.json", (route) => route.fulfill({ json: doc }));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(
    `${e2eUrl(SAMPLE, { rows: 20 })}&docUrl=${encodeURIComponent("/long-label.json")}`,
  );
  const heading = header(block(page, "orders-table"), "注文番号");
  await expect(arrowOf(heading)).toHaveText("↓");

  const fit = await heading.evaluate((th) => {
    const arrow = th.querySelector('span[aria-hidden="true"]')!;
    const label = arrow.previousElementSibling!;
    const cell = th.getBoundingClientRect();
    const box = arrow.getBoundingClientRect();
    return {
      labelCut: label.scrollWidth > label.clientWidth,
      arrowWidth: box.width,
      arrowInside: box.left >= cell.left && box.right <= cell.right,
    };
  });
  expect(fit).toEqual({ labelCut: true, arrowWidth: 12, arrowInside: true });
  expect(await axe(page, "orders-table")).toEqual([]);
});

test("the card view offers the column only as the sort that is applied to it", async ({ page }) => {
  await open(page, 390);
  const orders = block(page, "orders-table");
  const sales = block(page, "sales-table");
  const stock = block(page, "stock-table");
  await expect(stock.locator("[data-distill-card]").first()).toBeVisible();

  await expect(sales.getByRole("combobox").locator("option")).toHaveText([
    "指定なし",
    /地域.*昇順/,
    /店舗/,
    /店舗/,
    /売上/,
    /売上/,
  ]);
  const select = orders.getByRole("combobox");
  await expect(select.locator("option")).toHaveText(["指定なし", /注文番号.*降順/, /金額/, /金額/]);
  await expect(select.locator("option:checked")).toHaveText(/注文番号.*降順/);
  // Nothing left to sort by: no control at all.
  await expect(stock.getByRole("combobox")).toHaveCount(0);

  for (const id of ["sales-table", "orders-table", "stock-table"])
    expect(await axe(page, id), id).toEqual([]);

  // Once another choice is picked, the column's option is gone.
  await select.selectOption({ index: 2 });
  await expect(select.locator("option:checked")).toHaveText(/金額/);
  await expect(select.locator("option")).toHaveText(["指定なし", /金額/, /金額/]);
});

// No column can be sorted by, but the document wrote a sort: leaving it empties the choices under the reader.
test("the card sort select stays and keeps focus when its last sort is left", async ({ page }) => {
  const doc = JSON.parse(readFileSync(join(SAMPLES_DIR, `${SAMPLE}.json`), "utf8"));
  for (const column of doc.datasets.orders.columns) column.sortable = false;
  await page.route("**/none-sortable.json", (route) => route.fulfill({ json: doc }));
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto(
    `${e2eUrl(SAMPLE, { rows: 20 })}&docUrl=${encodeURIComponent("/none-sortable.json")}`,
  );
  const select = block(page, "orders-table").getByRole("combobox");
  await expect(select.locator("option")).toHaveText(["指定なし", /注文番号.*降順/]);
  await select.focus();
  await select.selectOption({ index: 0 });
  await expect(select.locator("option")).toHaveText(["指定なし"]);
  await expect(select).toBeFocused();
  expect(await axe(page, "orders-table")).toEqual([]);

  // The same document as a new object, as from a host that parses the JSON on every render.
  await showDocument(page, doc);
  await expect(select).toBeFocused();

  // Another document starts afresh: nothing to sort by and no sort, so no control, as when it is opened directly.
  leaveUnsorted(doc);
  await showDocument(page, doc);
  await expect(select).toHaveCount(0);
});

test("a document with nothing to sort by has no card sort select after one that had it", async ({
  page,
}) => {
  await open(page, 390);
  const select = block(page, "orders-table").getByRole("combobox");
  await expect(select).toHaveCount(1);
  const doc = JSON.parse(readFileSync(join(SAMPLES_DIR, `${SAMPLE}.json`), "utf8"));
  for (const column of doc.datasets.orders.columns) column.sortable = false;
  leaveUnsorted(doc);
  await showDocument(page, doc);
  await expect(select).toHaveCount(0);
});
