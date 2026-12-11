// The table features of v0.2 in a real browser: the total row, frozen columns, the CSV export of an
// inline dataset and the card view of narrow screens. Keyboard focus is in table-focus.spec.ts.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { download } from "../fixtures/download.ts";
import { parsePdf } from "../fixtures/pdf.ts";
import { e2eUrl, SAMPLES_DIR } from "../fixtures/samples.ts";

const SAMPLE = "clean/table-features";
const DOC_PATH = "/table-features-doc.json";

interface Doc {
  root: {
    children: {
      id: string;
      props: { mobile?: string; totalRow?: { values: Record<string, number> } };
    }[];
  };
}

const readSample = (name: string) =>
  JSON.parse(readFileSync(join(SAMPLES_DIR, `${name}.json`), "utf8")) as Doc;

function blockProps(doc: Doc, id: string) {
  const found = doc.root.children.find((child) => child.id === id);
  if (!found) throw new Error(`no block ${id}`);
  return found.props;
}

/** Opens the e2e page on a document that this spec wrote or edited. */
async function openDoc(page: Page, doc: unknown, query: Record<string, string> = {}) {
  await page.route(`**${DOC_PATH}`, (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify(doc) }),
  );
  await page.goto(`/e2e.html?${new URLSearchParams({ docUrl: DOC_PATH, ...query })}`);
}

const ready = (page: Page) =>
  expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-ready", "true");

const block = (page: Page, id: string) => page.locator(`[data-distill-block="${id}"]`);

/** The accessible name also holds the block title, so the button is looked up inside its block. */
const exportButton = (scope: Locator | Page) => scope.getByRole("button", { name: /Export CSV/ });

async function xOf(target: Locator) {
  const box = await target.boundingBox();
  if (!box) throw new Error("not rendered");
  return box.x;
}

const lefts = (targets: Locator) =>
  targets.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().x)));

const sidewaysOverflow = (target: Locator) =>
  target.evaluate((el) => el.scrollWidth - el.clientWidth);

test.describe("table total row", () => {
  test("shows the document's values under their columns, with its label or the default one", async ({
    page,
  }) => {
    // The totals of the sample are the sums of its rows. One is changed here, so that a total
    // computed from the rows would show.
    const doc = readSample(SAMPLE);
    const totalRow = blockProps(doc, "total-labelled").totalRow;
    if (!totalRow) throw new Error("the sample has no total row");
    totalRow.values["q3"] = 12345; // the rows add up to 70476
    await openDoc(page, doc);
    await ready(page);

    const labelled = block(page, "total-labelled");
    const headers = labelled.locator("thead th");
    const cells = labelled.locator("[data-distill-total-row] > *");
    await expect(headers).toHaveText(["Account", "Region", "Q1", "Q2", "Q3", "Q4"]);
    await expect(cells).toHaveText(["Grand total", "", "$67,492", "$66,984", "$12,345", "$66,628"]);
    expect(await lefts(cells)).toEqual(await lefts(headers));

    // No label in the document: the default one, in the locale of the document (en-US) and not of
    // the browser (ja-JP).
    const unlabelled = block(page, "total-default-label");
    await expect(unlabelled.locator("thead th")).toHaveText(["Account", "Q1", "Q2"]);
    await expect(unlabelled.locator("[data-distill-total-row] > *")).toHaveText([
      "Total",
      "$67,492",
      "$66,984",
    ]);
  });

  test("stays at the bottom of the table's own scroller while the rows scroll", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(e2eUrl(SAMPLE, { width: 360 }));
    await ready(page);

    const scroller = block(page, "ledger-table").locator("[data-distill-table-scroller]");
    const label = scroller.locator("[data-distill-total-row] > th");
    await expect(label).toHaveText("Ledger total");
    // the table is far down the page
    await scroller.scrollIntoViewIfNeeded();
    // From the bottom of the total row's cell (the cells are what sticks, not the row) to the
    // bottom of what the scroller shows.
    const distanceFromBottom = () =>
      label.evaluate((cell) => {
        const el = cell.closest("[data-distill-table-scroller]")!;
        const bottom = el.getBoundingClientRect().top + el.clientTop + el.clientHeight;
        return Math.abs(bottom - cell.getBoundingClientRect().bottom);
      });
    await expect.poll(distanceFromBottom).toBeLessThanOrEqual(1);

    // `aria-rowindex` of a data row that is in view there (the header is 1, there are 100000 rows).
    for (const { fraction, rowIndex } of [
      { fraction: 0.5, rowIndex: 50_001 },
      { fraction: 1, rowIndex: 100_001 },
    ]) {
      const { top, max } = await scroller.evaluate((el, f) => {
        const range = el.scrollHeight - el.clientHeight;
        el.scrollTop = range * f;
        return { top: el.scrollTop, max: range };
      }, fraction);
      expect(max, "there is a lot to scroll").toBeGreaterThan(1_000_000);
      expect(Math.abs(top - max * fraction), "the scroll moved").toBeLessThanOrEqual(1);
      await expect(scroller.locator(`tbody tr[aria-rowindex="${rowIndex}"]`)).toBeInViewport();
      await expect.poll(distanceFromBottom).toBeLessThanOrEqual(1);
    }
  });

  test("prints once, after the line for the omitted rows", async ({ page }) => {
    await page.goto(e2eUrl(SAMPLE, { target: "print", rows: 500 }));
    await ready(page);

    const pages = parsePdf(
      await page.pdf({ format: "A4", preferCSSPageSize: true, printBackground: true }),
    );
    const text = pages.map((p) => p.text).join("\n");
    expect(text.split("480 more rows"), "the omitted-rows line").toHaveLength(2);
    expect(text.split("Ledger total"), "the total label, once in the whole PDF").toHaveLength(2);
    expect(text.indexOf("Ledger total")).toBeGreaterThan(text.indexOf("480 more rows"));
  });
});

test.describe("table frozen columns", () => {
  test("stay put while the other columns and their headers scroll sideways", async ({ page }) => {
    await page.setViewportSize({ width: 700, height: 900 });
    await page.goto(e2eUrl(SAMPLE, { width: 700 }));
    await ready(page);

    const scroller = block(page, "frozen").locator("[data-distill-table-scroller]");
    const headers = scroller.locator("thead th");
    const firstRow = scroller.locator("tbody tr").first();
    const cells = firstRow.locator(":scope > *");
    await expect(scroller.locator("thead th[data-distill-frozen]")).toHaveCount(2);
    await expect(firstRow.locator("[data-distill-frozen]")).toHaveCount(2);
    const frozen = [headers.nth(0), headers.nth(1), cells.nth(0), cells.nth(1)];
    const before = await Promise.all(frozen.map(xOf));
    const header = headers.nth(4);
    const cell = cells.nth(4);
    const headerBefore = await xOf(header);
    const cellBefore = await xOf(cell);

    await scroller.evaluate((el) => {
      el.scrollLeft = 200;
    });
    await expect.poll(() => scroller.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    const scrolled = await scroller.evaluate((el) => el.scrollLeft);

    for (const [i, target] of frozen.entries())
      expect(Math.abs((await xOf(target)) - before[i]!), `frozen cell ${i}`).toBeLessThanOrEqual(1);
    const headerMoved = headerBefore - (await xOf(header));
    const cellMoved = cellBefore - (await xOf(cell));
    expect(Math.abs(headerMoved - scrolled), "the header scrolled").toBeLessThanOrEqual(1);
    expect(Math.abs(cellMoved - headerMoved), "the cell under it too").toBeLessThanOrEqual(1);
  });

  test("are not frozen on a narrow screen", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(e2eUrl(SAMPLE, { width: 360 }));
    await ready(page);

    const table = block(page, "frozen");
    await expect(table.locator("thead th")).toHaveCount(10);
    await expect(table.locator("[data-distill-frozen]")).toHaveCount(0);
  });
});

test.describe("table CSV export", () => {
  const doc = {
    version: "1",
    meta: { title: "CSV", locale: "en-US", currency: "USD", timezone: "Asia/Tokyo" },
    datasets: {
      entries: {
        type: "inline",
        columns: [
          { key: "name", label: "Name", type: "string" },
          { key: "amount", label: "Amount", type: "number", format: { style: "currency" } },
          { key: "opened", label: "Opened", type: "date", format: { dateStyle: "medium" } },
          { key: "memo", label: "Memo", type: "string" },
        ],
        rows: [
          { name: "Charlie", amount: 1200.5, opened: "2026-03-01", memo: "=1+1" },
          { name: "Alpha", amount: -5, opened: "2026-01-15", memo: "-5 adjustment" },
          { name: "Delta", amount: null, opened: null, memo: 'say "yes", then go' },
          { name: "Bravo", amount: 30, opened: "2026-02-10", memo: "north;south" },
        ],
      },
    },
    root: {
      id: "root",
      type: "grid",
      children: [
        {
          id: "entries",
          type: "table",
          title: "Quarterly entries",
          dataset: "entries",
          props: { totalRow: { label: "Grand total", values: { amount: 9999 } } },
        },
        // a title that shows nothing: a zero width space
        { id: "invisible-title", type: "table", title: "\u200B", dataset: "entries" },
      ],
    },
  };

  const HEADER = "\uFEFFName,Amount,Opened,Memo\r\n";
  const CHARLIE = "Charlie,1200.5,2026-03-01,'=1+1\r\n";
  const ALPHA = "Alpha,-5,2026-01-15,'-5 adjustment\r\n";
  const DELTA = 'Delta,,,"say ""yes"", then go"\r\n';
  const BRAVO = 'Bravo,30,2026-02-10,"north;south"\r\n';

  test("downloads the labels and raw values in the order on screen, without the total row", async ({
    page,
  }) => {
    await openDoc(page, doc, { csvExport: "1" });
    await ready(page);
    const table = block(page, "entries");
    await expect(table.locator("[data-distill-total-row]")).toContainText("Grand total");

    const asWritten = await download(page, () => exportButton(table).click());
    expect(asWritten.filename).toBe("Quarterly entries.csv");
    expect(asWritten.bytes).toEqual(Buffer.from(HEADER + CHARLIE + ALPHA + DELTA + BRAVO));

    const name = table.locator("thead th").first();
    await name.getByRole("button").click();
    await expect(name).toHaveAttribute("aria-sort", "ascending");
    const sorted = await download(page, () => exportButton(table).click());
    expect(sorted.bytes).toEqual(Buffer.from(HEADER + ALPHA + BRAVO + CHARLIE + DELTA));
  });

  test("names the file after the block id when the title shows nothing", async ({ page }) => {
    await openDoc(page, doc, { csvExport: "1" });
    await ready(page);

    const file = await download(page, () => exportButton(block(page, "invisible-title")).click());
    expect(file.filename).toBe("invisible-title.csv");
  });

  test("has no button on a table with csv: false", async ({ page }) => {
    await page.goto(`${e2eUrl(SAMPLE)}&csvExport=1`);
    await ready(page);

    await expect(exportButton(block(page, "total-labelled"))).toBeVisible();
    const off = block(page, "no-csv");
    await expect(off.locator("tbody tr").first()).toBeVisible();
    await expect(exportButton(off)).toHaveCount(0);
  });

  test("has no button at all unless the page turns the export on", async ({ page }) => {
    await page.goto(e2eUrl(SAMPLE));
    await ready(page);

    await expect(block(page, "total-labelled").locator("tbody tr").first()).toBeVisible();
    await expect(exportButton(page)).toHaveCount(0);
  });
});

test.describe("table card view at 390px", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("shows one card per row, one per line, and nothing scrolls sideways", async ({ page }) => {
    await page.goto(e2eUrl(SAMPLE));
    await ready(page);

    const table = block(page, "cards");
    const cards = table.locator("li[data-distill-card]");
    await expect(cards).toHaveCount(24);
    await expect(cards.first()).toContainText("ACC-001");
    await expect(cards.last()).toContainText("ACC-024");
    await expect(table.locator("tr")).toHaveCount(0);

    const boxes = await cards.evaluateAll((els) =>
      els.map((el) => {
        const { x, top, bottom } = el.getBoundingClientRect();
        return { x, top, bottom };
      }),
    );
    for (const [i, box] of boxes.entries()) {
      if (i === 0) continue;
      expect(box.x, `card ${i} starts at the same x`).toBe(boxes[0]!.x);
      expect(box.top, `card ${i} is below the one before`).toBeGreaterThanOrEqual(
        boxes[i - 1]!.bottom,
      );
    }

    expect(await sidewaysOverflow(page.locator("html")), "the page").toBeLessThanOrEqual(0);
    // this list is short enough to have no scroller of its own
    expect(await sidewaysOverflow(table.locator("ul")), "the list").toBeLessThanOrEqual(0);
  });

  test("shows the total row as a card after the list", async ({ page }) => {
    const doc = readSample("clean/table-features");
    blockProps(doc, "total-labelled").mobile = "cards";
    await openDoc(page, doc);
    await ready(page);

    const table = block(page, "total-labelled");
    await expect(table.locator("li[data-distill-card]").first()).toBeVisible();
    const total = table.locator("[data-distill-total-card]");
    await total.scrollIntoViewIfNeeded();
    await expect(total.getByRole("heading", { name: "Grand total" })).toBeVisible();
    for (const value of ["$67,492", "$66,984", "$70,476", "$66,628"]) {
      await expect(total.getByText(value, { exact: true })).toBeVisible();
    }
    const list = await table.locator("ul").boundingBox();
    const card = await total.boundingBox();
    expect(card?.y, "under the list").toBeGreaterThan((list?.y ?? 0) + (list?.height ?? 0));
    expect(await sidewaysOverflow(page.locator("html")), "the page").toBeLessThanOrEqual(0);
  });

  test("keeps only the cards around the scroll position of a 30000-row ref table", async ({
    page,
  }) => {
    const doc = readSample("clean/ref-table");
    blockProps(doc, "orders-table").mobile = "cards";
    // 30000 cards of 5 columns are 6.18M px, under the limit above which the table shows rows
    await openDoc(page, doc, { rows: "30000" });
    await ready(page);

    // The numbers of blocks/table/cards.tsx: a card has one 36px line (ROW_HEIGHT_PX) per column
    // (5 here) plus 8px padding and a 1px border above and below (CARD_PADDING_PX, CARD_BORDER_PX),
    // 8px lie between two cards (CARD_GAP_PX), and they scroll in 480px
    // (CARD_SCROLLER_MAX_HEIGHT_PX). The virtualiser renders the cards in view plus some around
    // them, capped (`extractRowIndexes`) at "index of the last in view - index of the first" + 20
    // (DOM_ROW_MARGIN). 480px can touch one card more than ceil(480 / slot), so that difference is
    // at most ceil(480 / slot).
    const cardHeight = 5 * 36 + 2 * (8 + 1);
    const bound = Math.ceil(480 / (cardHeight + 8)) + 20;

    const scroller = block(page, "orders-table").locator("[data-distill-table-scroller]");
    const cards = scroller.locator("li[data-distill-card]");
    await expect(cards.first()).toBeVisible();
    expect((await cards.first().boundingBox())?.height).toBe(cardHeight);
    expect(await scroller.evaluate((el) => el.clientHeight)).toBe(480);
    await expect(block(page, "orders-table").locator("tr")).toHaveCount(0);

    for (const { fraction, position } of [
      { fraction: 0, position: 1 },
      { fraction: 0.5, position: 15_000 },
      { fraction: 1, position: 30_000 },
    ]) {
      await scroller.evaluate((el, f) => {
        el.scrollTop = (el.scrollHeight - el.clientHeight) * f;
      }, fraction);
      const card = scroller.locator(`li[data-distill-card][aria-posinset="${position}"]`);
      await expect(card).toBeInViewport();
      await expect(card).toContainText(`受注ID ${position}`);
      await expect(card).toHaveAttribute("aria-setsize", "30000");
      expect(await cards.count(), `cards in the DOM at ${fraction}`).toBeLessThanOrEqual(bound);
      expect(await sidewaysOverflow(scroller), "the card scroller").toBeLessThanOrEqual(0);
      expect(await sidewaysOverflow(page.locator("html")), "the page").toBeLessThanOrEqual(0);
    }
  });

  test("shows rows when the cards of a 100000-row table would be too tall to scroll", async ({
    page,
  }) => {
    // 100000 cards of 5 columns would be 20.6M px, past what some browsers can scroll.
    const doc = readSample("clean/ref-table");
    blockProps(doc, "orders-table").mobile = "cards";
    // slow enough to look at the table while a new sort loads
    await openDoc(page, doc, { delay: "2000" });
    await ready(page);

    const table = block(page, "orders-table");
    const scroller = table.locator("[data-distill-table-scroller]");
    await expect(scroller.locator("tbody tr").first()).toBeVisible();
    await expect(table.locator("li[data-distill-card]")).toHaveCount(0);

    await scroller.scrollIntoViewIfNeeded();
    await scroller.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    // the header is row 1
    const last = scroller.locator('tbody tr[aria-rowindex="100001"]');
    await expect(last).toBeInViewport();
    await expect(last).toContainText("受注ID 100000");
    expect(await sidewaysOverflow(page.locator("html")), "the page").toBeLessThanOrEqual(0);

    // A new sort loads from scratch, without a total. The card view (its sort select) must not
    // come back meanwhile.
    await scroller.locator("thead th").first().getByRole("button").click();
    await expect(table.getByRole("status")).toBeVisible();
    // counted once, now: a retrying assertion would wait until the rows are back
    expect(await table.locator("select").count(), "the sort select of the card view").toBe(0);
    await expect(scroller.locator("thead th").first()).toHaveAttribute("aria-sort", "ascending");
    await expect(table.locator("li[data-distill-card]")).toHaveCount(0);
  });
});
