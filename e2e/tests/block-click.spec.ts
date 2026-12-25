// `onBlockClick` (design v1/m5.md 3.4): table rows and KPI items. Page: apps/playground/src/e2e/slots-click.tsx.
import { expect, test, type Locator, type Page } from "@playwright/test";

interface Click {
  kind: string;
  blockId: string;
  blockType: string;
  index?: number;
  row?: Record<string, unknown>;
  frozen?: boolean;
  ownProto?: boolean;
  native: string;
}

const block = (page: Page, id: string) => page.locator(`[data-distill-block="${id}"]`);
const clicks = (page: Page) =>
  page.evaluate(() => (window as unknown as { __sc: { clicks: Click[] } }).__sc.clicks);
const bodyRows = (page: Page) => block(page, "table").locator("tbody tr");

async function open(page: Page, query = "click=1") {
  await page.goto(`/slots-click.html?${query}`);
  await expect(bodyRows(page).first()).toBeVisible();
}

test("a table row click and Enter on a focused row send table_row", async ({ page }) => {
  await open(page);
  const second = bodyRows(page).nth(1);
  await expect(second).toHaveAttribute("tabindex", "0");
  await expect(second).toHaveCSS("cursor", "pointer");
  await second.locator("td").nth(1).click();
  await second.focus();
  await page.keyboard.press("Enter");
  const expected = {
    kind: "table_row",
    blockId: "table",
    blockType: "table",
    index: 1,
    row: { region: "r1", sales: 999, proto: "p1" },
    frozen: true,
    ownProto: true,
  };
  expect(await clicks(page)).toEqual([
    { ...expected, native: "click" },
    { ...expected, native: "keydown" },
  ]);
});

test("index is the shown order, from 0, after a sort", async ({ page }) => {
  await open(page);
  // Ascending by sales: the last row of the data comes first.
  await block(page, "table").getByRole("button", { name: "Sort by Sales" }).click();
  await expect(bodyRows(page).first()).toContainText("r2");
  await bodyRows(page).first().locator("td").nth(1).click();
  const [event] = await clicks(page);
  expect(event?.index).toBe(0);
  expect(event?.row?.region).toBe("r2");
});

test("controls and the open detail send nothing", async ({ page }) => {
  await open(page);
  const table = block(page, "table");
  await table.getByRole("button", { name: "Sort by Sales" }).click();
  await table.getByRole("button", { name: /CSV/ }).click();
  const toggle = bodyRows(page).first().getByRole("button");
  await toggle.click();
  await toggle.press("Enter");
  await toggle.press("Enter");
  const detail = table.locator("[data-distill-row-detail]");
  await expect(detail).toBeVisible();
  await detail.click();
  expect(await clicks(page)).toEqual([]);
});

test("a KPI item click and Enter send kpi_item", async ({ page }) => {
  await open(page);
  const item = block(page, "kpi").getByRole("listitem").nth(1);
  await expect(item).toHaveAttribute("tabindex", "0");
  await expect(item).toHaveCSS("cursor", "pointer");
  await item.click();
  await item.press("Enter");
  const expected = { kind: "kpi_item", blockId: "kpi", blockType: "kpi_grid", index: 1 };
  expect(await clicks(page)).toEqual([
    { ...expected, native: "click" },
    { ...expected, native: "keydown" },
  ]);
});

test("without onBlockClick rows and items are not focusable", async ({ page }) => {
  await open(page, "");
  await expect(bodyRows(page).first()).not.toHaveAttribute("tabindex");
  await expect(block(page, "kpi").getByRole("listitem").first()).not.toHaveAttribute("tabindex");
});

test("a print tree sends nothing", async ({ page }) => {
  await open(page, "click=1&target=print&mode=report");
  await expect(bodyRows(page).first()).not.toHaveAttribute("tabindex");
  await bodyRows(page).first().click();
  await block(page, "kpi").getByRole("listitem").first().click();
  expect(await clicks(page)).toEqual([]);
});

test("slides: an item on the screen sends the event", async ({ page }) => {
  await page.goto("/slots-click.html?click=1&mode=slides");
  await block(page, "kpi").getByRole("listitem").first().click();
  expect((await clicks(page)).map((c) => c.kind)).toEqual(["kpi_item"]);
});

test("slides: a row of a table on a slide sends the event", async ({ page }) => {
  await page.goto("/slots-click.html?click=1&mode=slides");
  await expect(block(page, "kpi")).toBeVisible();
  const row = bodyRows(page).nth(1);
  // Walk the deck to the slide that has the table.
  await expect(async () => {
    if (!(await row.isVisible())) await page.keyboard.press("ArrowRight");
    await expect(row).toBeVisible({ timeout: 500 });
  }).toPass();
  await row.locator("td").nth(1).click();
  expect((await clicks(page)).map((c) => [c.kind, c.index])).toEqual([["table_row", 1]]);
});

test("virtual rows: index counts from the first row of the data", async ({ page }) => {
  await open(page, "click=1&big=1");
  const scroller = block(page, "table").locator("[data-distill-table-scroller]");
  await scroller.evaluate((el) => el.scrollTo(0, 8000));
  const row = block(page, "table").getByRole("row", { name: /r230\b/ });
  await row.locator("td").nth(1).click();
  const [event] = await clicks(page);
  expect(event?.index).toBe(230);
});

test("cards (narrow screen): a card is a row", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/slots-click.html?click=1");
  const card = block(page, "table").locator("[data-distill-card]").nth(1);
  await card.click({ position: { x: 20, y: 10 } });
  await card.press("Enter");
  await card.getByRole("button").click();
  expect((await clicks(page)).map((c) => [c.kind, c.index])).toEqual([
    ["table_row", 1],
    ["table_row", 1],
  ]);
});

test("an exception of the handler is thrown, and the table stays", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await open(page, "click=1&throwClick=1");
  await bodyRows(page).first().locator("td").nth(1).click();
  await expect.poll(() => errors).toEqual(["e2e: click handler"]);
  await expect(bodyRows(page)).toHaveCount(3);
});

test("Enter is consumed before the handler runs", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    window.addEventListener("keydown", (e) => {
      document.body.dataset["prevented"] = String(e.defaultPrevented);
    });
  });
  await bodyRows(page).first().press("Enter");
  await expect(page.locator("body")).toHaveAttribute("data-prevented", "true");
  expect(await clicks(page)).toHaveLength(1);
});

// Drag from the start of `from` to the end of `to`, both inside one row or item.
async function drag(page: Page, from: Locator, to: Locator) {
  await from.scrollIntoViewIfNeeded();
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  await page.mouse.move(a.x + 1, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width - 1, b.y + b.height / 2, { steps: 8 });
  await page.mouse.up();
}

for (const shadow of ["", "&shadow=1"]) {
  const title = `a drag that selects text sends nothing${shadow}`;
  test(title, { tag: "@cross-browser" }, async ({ page }) => {
    await open(page, `click=1${shadow}`);
    const cells = bodyRows(page).first().locator("td");
    await drag(page, cells.nth(1), cells.nth(1));
    const item = block(page, "kpi").getByRole("listitem").first();
    await drag(page, item, item);
    expect(await clicks(page)).toEqual([]);
    // A plain click afterwards still counts.
    await cells.nth(1).click();
    expect(await clicks(page)).toHaveLength(1);
  });
}

for (const wrap of ["label", "link"]) {
  test(`inside a host ${wrap} rows and items still send events`, async ({ page }) => {
    await open(page, `click=1&wrap=${wrap}`);
    await bodyRows(page).nth(1).locator("td").nth(1).click();
    await block(page, "kpi").getByRole("listitem").first().click();
    expect((await clicks(page)).map((c) => c.kind)).toEqual(["table_row", "kpi_item"]);
  });
}

// A virtual list unmounts what scrolls out. A focused row or card must not take the focus with it to the
// body, where PageDown no longer reaches the scroller.
for (const [name, query, width] of [
  ["rows", "", 1280],
  ["cards", "", 375],
  ["rows, host scroller", "&host=1&rows=1", 375],
  ["cards, host scroller", "&host=1", 375],
] as const) {
  test(`virtual ${name}: the focus stays with the scroller when its entry leaves`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/slots-click.html?click=1&big=1${query}`);
    const table = block(page, "table");
    const entry = table.locator("tbody tr[tabindex], [data-distill-card][tabindex]").first();
    const hosted = query.includes("host=1");
    const region = table.locator("[data-distill-table-scroller]");
    const scroller = hosted ? page.locator("#host-scroller") : region;
    if (hosted) await table.evaluate((el) => el.scrollIntoView());
    await entry.focus();
    const focused = (await entry.elementHandle())!;
    await scroller.evaluate((el) => el.scrollBy(0, 6000));
    // Where the focus goes: the table's scroll region; cards in a host scroller have none but the list.
    const target = hosted && !query.includes("rows=1") ? table.getByRole("list") : region;
    await expect(target).toBeFocused();
    const top = await scroller.evaluate((el) => el.scrollTop);
    await page.keyboard.press("PageDown");
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(top);
    // The entry is not kept rendered for the focus.
    expect(await focused.evaluate((el) => el.isConnected)).toBe(false);
  });
}

test("virtual rows: a focus that had left the table is not taken back", async ({ page }) => {
  await open(page, "click=1&big=1");
  const scroller = block(page, "table").locator("[data-distill-table-scroller]");
  await bodyRows(page).nth(1).focus();
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await scroller.evaluate((el) => el.scrollTo(0, 8000));
  await expect(block(page, "table").getByRole("row", { name: /r230\b/ })).toBeVisible();
  await expect(page.locator("body")).toBeFocused();
});

test("without onBlockClick a virtual table does not move the focus", async ({ page }) => {
  await open(page, "big=1");
  const scroller = block(page, "table").locator("[data-distill-table-scroller]");
  // The row's detail button is focusable without a handler too.
  await block(page, "table").locator("tbody tr button").first().focus();
  await scroller.evaluate((el) => el.scrollTo(0, 8000));
  await expect(block(page, "table").getByRole("row", { name: /r230\b/ })).toBeVisible();
  await expect(page.locator("body")).toBeFocused();
});
