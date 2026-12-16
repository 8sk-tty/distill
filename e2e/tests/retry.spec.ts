// Retry of a ref table (M3 D1, m3.md 3.19) in a real browser: the retry button of a table whose first page failed
// (whole-table failure) and of one failed page, the focus that stays in the table, and the polite live region that
// says "loading" and then the result.
//
// The playground's resolver builds every row with `Object.fromEntries`, so a page can be made to fail from here: an
// init script patches it to throw while `window.failOrders` is set and the entries carry an `orderId` key.
// No fixed sleeps: every wait is a condition; the resolver delay (`delay=`) only keeps "loading" on screen long
// enough to be observed.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { e2eUrl } from "../fixtures/samples.ts";

const ROW_HEIGHT_PX = 36;
// samples/clean/ref-table.json is ja-JP: the strings below are the ja messages of packages/react/src/i18n.
const RETRY = "再試行";
const LOADING = "読み込み中";
const FAILED = "表示できませんでした";
const BLOCK = '[data-distill-block="orders-table"]';

declare global {
  interface Window {
    failOrders?: boolean;
  }
}

const live = (page: Page): Locator => page.locator(`${BLOCK} [aria-live="polite"]`);
/** The table's root: the element that keeps the focus after a press (the parent of the live region). */
const root = (page: Page): Locator => live(page).locator("xpath=..");
const scroller = (page: Page): Locator => page.locator("[data-distill-table-scroller]");

async function open(page: Page, failing: boolean, delay: number): Promise<void> {
  await page.addInitScript(() => {
    const original = Object.fromEntries.bind(Object);
    Object.fromEntries = ((entries: Iterable<readonly [PropertyKey, unknown]>) => {
      const list = Array.from(entries);
      if (window.failOrders && list.some(([key]) => key === "orderId")) {
        throw new Error("e2e: this orders page fails");
      }
      return original(list);
    }) as typeof Object.fromEntries;
    // Set before any script of the page runs: the first page fails.
    window.failOrders = new URLSearchParams(location.search).get("fail") === "1";
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  const url = e2eUrl("clean/ref-table", { delay });
  await page.goto(failing ? `${url}&fail=1` : url);
  await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-tier", "wide");
}

test.describe("retry of a ref table", () => {
  test("whole-table failure: the button keeps the focus in the table and the live region follows the retry", async ({
    page,
  }) => {
    await open(page, true, 400);
    const retry = page.locator(BLOCK).getByRole("button", { name: RETRY });
    await expect(retry).toBeVisible();
    // Nothing was pressed yet: the live region says nothing.
    await expect(live(page)).toHaveText("");

    await page.evaluate(() => {
      window.failOrders = false;
    });
    await retry.focus();
    await page.keyboard.press("Enter");

    // The pressed button is gone with the failure, yet the focus did not fall back to the page.
    await expect(live(page)).toHaveText(LOADING);
    await expect(root(page)).toBeFocused();
    // The rows arrive: the focus stays, and nothing is left to announce.
    await expect(page.getByText("受注ID 1", { exact: true })).toBeVisible();
    await expect(retry).toHaveCount(0);
    await expect(root(page)).toBeFocused();
    await expect(live(page)).toHaveText("");
  });

  test("whole-table failure that stays: the live region says the table could not be displayed", async ({
    page,
  }) => {
    await open(page, true, 300);
    const retry = page.locator(BLOCK).getByRole("button", { name: RETRY });
    await expect(retry).toBeVisible();
    await retry.click();
    // Still failing: after the loading note the failure is announced, and the button is there again.
    await expect(live(page)).toHaveText(FAILED);
    await expect(retry).toBeVisible();
    await expect(root(page)).toBeFocused();
  });

  test("a failed page: its Retry button keeps the focus in the table, and the rows come back", async ({
    page,
  }) => {
    await open(page, false, 200);
    await expect(page.getByText("受注ID 1", { exact: true })).toBeVisible();
    await page.evaluate(() => {
      window.failOrders = true;
    });
    // Row 550 is in the middle of a data page: no other page is asked for.
    await scroller(page).evaluate((el, top) => {
      el.scrollTop = top;
    }, 550 * ROW_HEIGHT_PX);
    const retry = scroller(page).getByRole("button", { name: RETRY }).first();
    await expect(retry).toBeVisible();
    await page.evaluate(() => {
      window.failOrders = false;
    });
    await retry.focus();
    await page.keyboard.press("Enter");

    await expect(root(page)).toBeFocused();
    await expect(scroller(page).getByRole("button", { name: RETRY })).toHaveCount(0);
    await expect(scroller(page).getByText("受注ID 551", { exact: true })).toBeVisible();
    await expect(root(page)).toBeFocused();
    await expect(live(page)).toHaveText("");
    // A key press leaves the focus where a keyboard user can see it: the root draws the focus ring.
    await expect(root(page)).toHaveCSS("outline-style", "solid");
    await expect(root(page)).toHaveCSS("outline-width", "2px");
  });
});

test.describe("the focus of a ref table that is not being retried", () => {
  test("a click on a cell does not move the focus to the table root, and the root is a tab stop only while a retry press keeps the focus", async ({
    page,
  }) => {
    await open(page, false, 0);
    await expect(page.getByText("受注ID 1", { exact: true })).toBeVisible();
    // Nothing was pressed: the root has no tabindex, so it is no target of a click.
    await expect(root(page)).not.toHaveAttribute("tabindex", /.*/);
    await page.getByText("受注ID 1", { exact: true }).click();
    await expect(root(page)).not.toBeFocused();
    await expect(scroller(page)).toBeFocused(); // the nearest focusable ancestor of the cell

    // A press keeps the focus in the root (tabindex -1) ...
    await page.evaluate(() => {
      window.failOrders = true;
    });
    await scroller(page).evaluate((el, top) => {
      el.scrollTop = top;
    }, 550 * ROW_HEIGHT_PX);
    const retry = scroller(page).getByRole("button", { name: RETRY }).first();
    await expect(retry).toBeVisible();
    await page.evaluate(() => {
      window.failOrders = false;
    });
    await retry.click();
    await expect(root(page)).toBeFocused();
    await expect(root(page)).toHaveAttribute("tabindex", "-1");
    await expect(scroller(page).getByText("受注ID 551", { exact: true })).toBeVisible();
    // ... and loses the tabindex with the focus.
    await scroller(page).getByText("受注ID 551", { exact: true }).click();
    await expect(root(page)).not.toBeFocused();
    await expect(root(page)).not.toHaveAttribute("tabindex", /.*/);
  });
});
