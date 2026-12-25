// Keyboard focus in a table with parts that stay put: it must not end up under the frozen columns or
// the sticky header, and the sticky header buttons must not make the table jump.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { e2eUrl, SAMPLES_DIR } from "../fixtures/samples.ts";

const SAMPLE = "clean/table-features";
const DOC_PATH = "/table-focus-doc.json";
/** Columns are frozen from 640; at this width the block `frozen` scrolls sideways. */
const WIDTH = 700;

interface Doc {
  datasets: { ledger: { columns: object[] } };
  root: { children: { id: string; props: Record<string, unknown> }[] };
}

/** The file is served as a document, so that a test can `edit` it before the page loads it. */
async function open(page: Page, width: number, edit?: (doc: Doc) => void) {
  const doc = JSON.parse(readFileSync(join(SAMPLES_DIR, `${SAMPLE}.json`), "utf8")) as Doc;
  edit?.(doc);
  await page.route(`**${DOC_PATH}`, (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify(doc) }),
  );
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`${e2eUrl(SAMPLE)}&${new URLSearchParams({ docUrl: DOC_PATH })}`);
}

const scrollerOf = (page: Page, title: string) =>
  page.locator(`[data-distill-table-scroller][aria-label="${title}"]`);

const sortButton = (scroller: Locator, label: string) =>
  scroller.getByRole("button", { name: `Sort by ${label}`, exact: true });

const focusWithoutScrolling = (target: Locator) =>
  target.evaluate((el: HTMLElement) => el.focus({ preventScroll: true }));

const position = (scroller: Locator) =>
  scroller.evaluate((el) => ({ top: el.scrollTop, left: el.scrollLeft }));

const frames = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );

async function box(target: Locator) {
  const found = await target.boundingBox();
  if (!found) throw new Error("not rendered");
  return found;
}

const rightOf = async (target: Locator) => {
  const { x, width } = await box(target);
  return x + width;
};

const bottomOf = async (target: Locator) => {
  const { y, height } = await box(target);
  return y + height;
};

test.describe("table focus: frozen columns", () => {
  for (const { key, from } of [
    { key: "Shift+Tab", from: "Q1" },
    { key: "Tab", from: "Owner" },
  ]) {
    test(`${key} onto a header button under them brings it out`, async ({ page }) => {
      await open(page, WIDTH);
      const table = scrollerOf(page, "Two frozen columns");
      const lastFrozen = table.locator("thead th[data-distill-frozen]").last();
      await expect(lastFrozen).toBeVisible();
      await table.evaluate((el) => {
        el.scrollLeft = 200;
      });
      const target = sortButton(table, "Region");
      expect(await rightOf(target), "Region starts out hidden").toBeLessThanOrEqual(
        (await rightOf(lastFrozen)) + 0.5,
      );

      await focusWithoutScrolling(sortButton(table, from));
      await page.keyboard.press(key);

      await expect(target).toBeFocused();
      await expect
        .poll(async () => (await box(target)).x - (await rightOf(lastFrozen)), {
          message: "px from the frozen edge to the focused button",
        })
        .toBeGreaterThanOrEqual(-0.5);
    });
  }
});

test.describe("table focus: sticky header", () => {
  test(
    "Shift+Tab onto a Retry button under it brings it out",
    { tag: "@cross-browser" },
    async ({ page, browserName }) => {
      // Safari on macOS reaches buttons with Option+Tab only, unless the person turned on Tab for every
      // control; WebKit on Linux (CI) reaches them with Tab.
      const optionTab = browserName === "webkit" && process.platform === "darwin";
      const backwards = optionTab ? "Alt+Shift+Tab" : "Shift+Tab";
      // The one focusable element of a body row is the Retry button of a failed row. The playground's
      // resolver builds each row with `Object.fromEntries`, so a page can be made to fail from here.
      await page.addInitScript(() => {
        const original = Object.fromEntries.bind(Object);
        Object.fromEntries = ((entries: Iterable<readonly [PropertyKey, unknown]>) => {
          const list = Array.from(entries);
          const failing = (window as { failLedger?: boolean }).failLedger;
          if (failing && list.some(([key]) => key === "postedOn")) {
            throw new Error("e2e: this ledger page fails");
          }
          return original(list);
        }) as typeof Object.fromEntries;
      });
      await open(page, WIDTH);
      const ledger = scrollerOf(page, "Ledger");
      await expect(ledger.getByText("Entry 1", { exact: true })).toBeVisible();
      await page.evaluate(() => {
        (window as { failLedger?: boolean }).failLedger = true;
      });
      // Rows 550 and 551 are in the middle of a data page: moving a few rows asks for no other page,
      // which would load the failed one again and take the buttons away.
      await ledger.evaluate((el) => {
        el.scrollTop = 550 * 36;
      });
      const retry = (rowIndex: number) =>
        ledger.locator(`tr[aria-rowindex="${rowIndex}"]`).getByRole("button", { name: "Retry" });
      const target = retry(552);
      await expect(target).toBeAttached();
      const offset = (await box(target)).y - (await box(ledger)).y;
      await ledger.evaluate((el, by) => {
        el.scrollTop += by;
      }, offset);
      const header = ledger.locator("thead th").first();
      expect(await bottomOf(target), "the button starts out hidden").toBeLessThanOrEqual(
        (await bottomOf(header)) + 0.5,
      );

      await focusWithoutScrolling(retry(553));
      await page.keyboard.press(backwards);
      await expect(target).toBeFocused();
      await expect
        .poll(async () => (await box(target)).y - (await bottomOf(header)), {
          message: "px from the header's bottom edge to the focused button",
        })
        .toBeGreaterThanOrEqual(-0.5);
    },
  );
});

test.describe("table focus: no jumps on the header buttons", () => {
  test("down and sideways: tabbing across the header keeps the position", async ({ page }) => {
    // The sample's ledger does not scroll sideways at a width that freezes columns, so this copy
    // of it has six more columns (and a second frozen one).
    await open(page, WIDTH, (doc) => {
      for (let n = 1; n <= 6; n++) {
        doc.datasets.ledger.columns.push({ key: `extra${n}`, label: `Extra ${n}`, type: "string" });
      }
      doc.root.children.find((block) => block.id === "ledger-table")!.props.frozenColumns = 2;
    });
    const ledger = scrollerOf(page, "Ledger");
    await expect(ledger.locator("thead th[data-distill-frozen]")).toHaveCount(2);
    await expect(ledger.getByText("Entry 1", { exact: true })).toBeVisible();
    await ledger.evaluate((el) => {
      el.scrollTop = 2000;
      el.scrollLeft = 300;
    });
    expect(await position(ledger)).toEqual({ top: 2000, left: 300 });
    const buttons = ledger.locator("thead button");
    await expect(buttons).toHaveCount(10);
    await focusWithoutScrolling(ledger);

    const forward = Array.from({ length: 10 }, (_, i) => ({ key: "Tab", index: i }));
    const back = Array.from({ length: 9 }, (_, i) => ({ key: "Shift+Tab", index: 8 - i }));
    for (const { key, index } of [...forward, ...back]) {
      const before = await position(ledger);
      await page.keyboard.press(key);
      await expect(buttons.nth(index)).toBeFocused();
      await frames(page);
      const after = await position(ledger);
      const step = `${key} onto header button ${index}`;
      expect(after.top, `scrollTop after ${step}`).toBe(2000);
      // The first two are frozen: always in view, so nothing may move for them.
      if (index < 2) expect(after.left, `scrollLeft after ${step}`).toBe(before.left);
    }
  });

  test("a plain table: focusing a frozen header button keeps the position", async ({ page }) => {
    await open(page, WIDTH);
    const table = scrollerOf(page, "Two frozen columns");
    await expect(table.locator("thead th[data-distill-frozen]")).toHaveCount(2);
    await table.evaluate((el) => {
      el.scrollLeft = 300;
    });
    await focusWithoutScrolling(table);
    for (const label of ["Account", "Owner"]) {
      await page.keyboard.press("Tab");
      await expect(sortButton(table, label)).toBeFocused();
      await frames(page);
      expect(await position(table), `after Tab onto ${label}`).toEqual({ top: 0, left: 300 });
    }
  });
});

test("table focus: nothing is frozen at a narrow width", async ({ page }) => {
  await open(page, 390);
  await expect(scrollerOf(page, "Two frozen columns").locator("thead th").first()).toBeVisible();
  await expect(scrollerOf(page, "Ledger").locator("thead th").first()).toBeVisible();
  await expect(page.locator("[data-distill-frozen]")).toHaveCount(0);
});
