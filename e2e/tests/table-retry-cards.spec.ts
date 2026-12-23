// Retry of a ref table whose mobile view is "cards" (m3.md 3.19). The first load fails while the number of rows is
// unknown, so the rows view shows the error; the retry brings the count and the table changes to cards. The focus and
// the live region follow to the card view. The document is served through `docUrl` and `page.route`.
import { expect, type Page, test } from "@playwright/test";

const DOC_PATH = "/__e2e__/retry-cards.json";
const BLOCK = '[data-distill-block="orders"]';

const document_ = {
  version: "1",
  meta: { title: "retry" },
  datasets: {
    orders: {
      type: "ref",
      sourceKey: "orders",
      columns: [
        { key: "orderId", label: "Order", type: "string" },
        { key: "sales", label: "Sales", type: "number" },
      ],
    },
  },
  root: {
    id: "root",
    type: "grid",
    children: [{ id: "orders", type: "table", dataset: "orders", props: { mobile: "cards" } }],
  },
};

test.use({ viewport: { width: 390, height: 800 } });

async function open(page: Page): Promise<void> {
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: document_ }));
  const params = new URLSearchParams({ docUrl: DOC_PATH, failResolvers: "1", rows: "20" });
  await page.goto(`/e2e.html?${params}`);
}

const heal = (page: Page) =>
  page.evaluate(() => ((window as { __distillHeal?: boolean }).__distillHeal = true));

test("the card view takes over the focus and the live region of the pressed retry", async ({
  page,
}) => {
  await open(page);
  const block = page.locator(BLOCK);
  const retry = block.getByRole("button", { name: "Retry" });
  await expect(retry).toBeVisible();
  await heal(page);
  await retry.focus();
  await page.keyboard.press("Enter");

  await expect(block.locator("[data-distill-card]").first()).toBeVisible();
  const live = block.locator("span.ds\\:sr-only[aria-live=polite]");
  await expect(live).toHaveCount(1);
  await expect(live).toHaveText("");
  await expect(live.locator("xpath=..")).toBeFocused();
});
