// Cursor paging and `transform.pick` of samples/clean/m3-tables.json (M3 D1, m3.md 3.19) in a real browser.
//   audit-table  a ref dataset with `paging: "cursor"` (sourceKey audit-log), served by the e2e page's `cursor=` fixture
//                (e2e/fixtures/resolver.ts); every query it receives is in window.__distill.cursorQueries["audit-log"].
//   late-only    an inline dataset with `transform { filter, sort, limit, pick }`: only the picked columns are shown.
// What the page records and what the DOM shows are the only evidence. No fixed sleeps: every wait is a condition.
//
// The cursor tests need the Renderer to hand `cursorResolvers` to the data layer AND to judge a cursor-paged dataset
// by them (renderer/block-frame.tsx, a frozen seam of the stage branch). Without that, the table shows the
// missing-resolver fallback and these tests fail at their first wait.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { download } from "../fixtures/download.ts";
import { e2eUrl } from "../fixtures/samples.ts";

const SAMPLE = "clean/m3-tables";
const KEY = "audit-log";
const ROW_HEIGHT_PX = 36;
const PAGE_SIZE = 100;

test.use({ viewport: { width: 1280, height: 900 }, locale: "en-US" });

type Query = { cursor?: string; pageSize: number; purpose: string };

const block = (page: Page, id: string): Locator => page.locator(`[data-distill-block="${id}"]`);
const scrollerOf = (page: Page): Locator =>
  block(page, "audit-table").locator("[data-distill-table-scroller]");
const ready = (page: Page) =>
  expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-ready", "true");

const queries = (page: Page): Promise<Query[]> =>
  page.evaluate(
    (key) =>
      JSON.parse(
        JSON.stringify(
          (
            window as unknown as {
              __distill: { cursorQueries: Record<string, Query[]> };
            }
          ).__distill.cursorQueries[key] ?? [],
        ),
      ) as Query[],
    KEY,
  );

/** The cursors of the queries of one purpose, in call order (a first-page query has none). */
const cursorsOf = (all: Query[], purpose: string): (string | undefined)[] =>
  all.filter((q) => q.purpose === purpose).map((q) => q.cursor);

const rowCount = async (scroller: Locator): Promise<number> =>
  Number(await scroller.locator("table").getAttribute("aria-rowcount"));

/** `cursor=`, `cursorSizes=`, `cursorChange=` and `csvExport=` are host switches of the e2e page, not PageOptions: they go on the URL by hand. */
async function open(
  page: Page,
  query: {
    cursor: "paged" | "no-total";
    cursorSizes?: string;
    cursorChange?: "1";
    csvExport?: "1";
  },
  options: Parameters<typeof e2eUrl>[1] = {},
) {
  await page.goto(`${e2eUrl(SAMPLE, options)}&${new URLSearchParams(query)}`);
  await ready(page);
}

test.describe("cursor paging (audit-table), screen", () => {
  test("cursor=paged: page 0 comes without a cursor, the next pages follow the cursors one by one, and the table sizes itself by `total`", async ({
    page,
  }) => {
    await open(page, { cursor: "paged" });
    const scroller = scrollerOf(page);
    await expect(scroller.getByText("Actor 1", { exact: true })).toBeVisible();
    // The resolver answers `total` (100 000 rows): the table is that long (+ the header row).
    expect(await rowCount(scroller)).toBe(100_001);
    const first = await queries(page);
    expect(first[0]).toMatchObject({ purpose: "screen", pageSize: PAGE_SIZE });
    expect(first[0]!.cursor).toBeUndefined();

    await scroller.evaluate((el, top) => {
      el.scrollTop = top;
    }, 250 * ROW_HEIGHT_PX);
    await expect(scroller.getByText("Actor 251", { exact: true })).toBeVisible();

    const all = await queries(page);
    const cursors = cursorsOf(all, "screen");
    // Sequential: the first query has no cursor, every other one carries one, and no cursor is used twice.
    expect(cursors[0]).toBeUndefined();
    const used = cursors.slice(1);
    expect(used.length).toBeGreaterThanOrEqual(2);
    expect(used.every((c) => typeof c === "string" && c.length > 0)).toBe(true);
    expect(new Set(used).size).toBe(used.length);
    // Never past what was asked for: page 4 is the farthest page of the window (pages 0..4).
    expect(cursors.length).toBeLessThanOrEqual(5);
  });

  test("cursor=no-total: the table starts a page past what it has read, and a jump down loads one page at a time", async ({
    page,
  }) => {
    await open(page, { cursor: "no-total" });
    const scroller = scrollerOf(page);
    await expect(scroller.getByText("Actor 1", { exact: true })).toBeVisible();
    // 100 rows read + "there is more": the virtual length is one row past them (+ the header row).
    await expect.poll(() => rowCount(scroller)).toBe(PAGE_SIZE + 1 + 1);

    // Every scroll to the end shows the loading rows, the next page answers, and the table is longer.
    let length = await rowCount(scroller);
    for (let step = 0; step < 3; step++) {
      await scroller.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      // exactly one page more: the table never asks for two pages at once
      await expect.poll(() => rowCount(scroller)).toBe(length + PAGE_SIZE);
      length = await rowCount(scroller);
    }
    const cursors = cursorsOf(await queries(page), "screen");
    expect(cursors[0]).toBeUndefined();
    const used = cursors.slice(1);
    expect(used.length).toBeGreaterThanOrEqual(3);
    expect(new Set(used).size).toBe(used.length);
  });
});

test.describe("cursor paging (audit-table), print", () => {
  test("print reads the pages up to maxRows (500), in purpose print, and omits the rest", async ({
    page,
  }) => {
    await open(page, { cursor: "paged" }, { target: "print", rows: 700 });
    const table = block(page, "audit-table");
    await expect(table.locator("tbody tr")).toHaveCount(500);
    await expect(table.getByText("Actor 500", { exact: true })).toBeVisible();
    await expect(table.getByText("200 more rows")).toBeVisible();

    const all = await queries(page);
    const printed = cursorsOf(all, "print");
    expect(printed).toHaveLength(5);
    expect(printed[0]).toBeUndefined();
    expect(new Set(printed.slice(1)).size).toBe(4);
    expect(all.some((q) => q.purpose === "screen")).toBe(false);
  });

  test("print of a cursor dataset without `total`: the omitted line says there are more rows, never a count", async ({
    page,
  }) => {
    await open(page, { cursor: "no-total" }, { target: "print", rows: 700 });
    const table = block(page, "audit-table");
    await expect(table.locator("tbody tr")).toHaveCount(500);
    await expect(table.getByText("Other rows are omitted")).toBeVisible();
    await expect(table.getByText(/\d+ more rows/)).toHaveCount(0);
  });
});

// m10-rc2.md 3.2: a response of any size is cut into the pages of 100 the table reads.
for (const [name, cursorSizes] of [
  ["37 rows per response", "37"],
  ["uneven and empty responses", "37,0,1,250,0,0,99,100,3"],
] as const) {
  test.describe(`cursor paging (audit-table), ${name}`, () => {
    for (const cursor of ["paged", "no-total"] as const) {
      test(`cursor=${cursor}: scrolling reaches the last row`, async ({ page }) => {
        await open(page, { cursor, cursorSizes }, { rows: 450 });
        const scroller = scrollerOf(page);
        await expect(scroller.getByText("Actor 1", { exact: true })).toBeVisible();
        await expect(async () => {
          await scroller.evaluate((el) => {
            el.scrollTop = el.scrollHeight;
          });
          await expect(scroller.getByText("Actor 450", { exact: true })).toBeVisible({
            timeout: 500,
          });
        }).toPass();
        // The end was read: the length is exact (+ the header row).
        await expect.poll(() => rowCount(scroller)).toBe(451);
        // The rows in the middle are the ones of the source, not shifted by the response sizes.
        await scroller.evaluate((el, top) => {
          el.scrollTop = top;
        }, 200 * ROW_HEIGHT_PX);
        await expect(scroller.getByText("Actor 201", { exact: true })).toBeVisible();
        await expect(scroller.getByText("Actor 202", { exact: true })).toBeVisible();
      });
    }

    test("print shows the first 500 rows in order and omits the rest", async ({ page }) => {
      await open(page, { cursor: "paged", cursorSizes }, { target: "print", rows: 700 });
      const table = block(page, "audit-table");
      await expect(table.locator("tbody tr")).toHaveCount(500);
      for (const n of [1, 37, 38, 100, 101, 500])
        await expect(table.locator("tbody tr").nth(n - 1)).toContainText(`Actor ${n}`);
      await expect(table.getByText("200 more rows")).toBeVisible();
    });
  });
}

// m10-rc2.md 3.2: a response read again with another row count fails its page, and Retry starts over.
test.describe("cursor paging (audit-table), a changed response", () => {
  test("Retry shows the first rows again, scrolling works on, and the focus stays in the table", async ({
    page,
  }) => {
    // One response per page: none is held, so going back reads the second one again.
    await open(page, { cursor: "paged", cursorSizes: "100", cursorChange: "1" }, { rows: 450 });
    const scroller = scrollerOf(page);
    const table = block(page, "audit-table");
    const scrollTo = (row: number) =>
      scroller.evaluate((el, top) => {
        el.scrollTop = top;
      }, row * ROW_HEIGHT_PX);
    await expect(scroller.getByText("Actor 1", { exact: true })).toBeVisible();
    for (const row of [150, 250, 350, 440]) {
      await scrollTo(row);
      await expect(scroller.getByText(`Actor ${row + 1}`, { exact: true })).toBeVisible();
    }

    await scrollTo(150);
    const retry = table.getByRole("button", { name: /^Retry/ }).first();
    await expect(retry).toBeVisible();
    await retry.focus();
    await page.keyboard.press("Enter");

    await expect(scroller.getByText("Actor 1", { exact: true })).toBeVisible();
    await expect(table.getByRole("button", { name: /^Retry/ })).toHaveCount(0);
    await expect(table.locator('[data-distill-row-state="loading"]')).toHaveCount(0);
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(0);
    expect(
      await table.evaluate(
        (el) => el === document.activeElement || el.contains(document.activeElement),
      ),
    ).toBe(true);

    for (const row of [150, 250, 440]) {
      await scrollTo(row);
      await expect(scroller.getByText(`Actor ${row + 1}`, { exact: true })).toBeVisible();
    }
    await expect.poll(() => rowCount(scroller)).toBe(451);
  });
});

test.describe("cursor paging (audit-table), Ctrl+P", () => {
  test("prints the rows already loaded with the loaded-rows note, and asks for nothing more", async ({
    page,
  }) => {
    await open(page, { cursor: "paged" });
    await expect(scrollerOf(page).getByText("Actor 1", { exact: true })).toBeVisible();
    const before = await queries(page);

    // Added after the renderer listener, so it sees the tree as it is printed (page.pdf fires beforeprint).
    await page.evaluate(() => {
      window.addEventListener("beforeprint", () => {
        (window as unknown as { __printed?: string }).__printed =
          document.querySelector('[data-distill-block="audit-table"]')?.textContent ?? "";
      });
    });
    await page.pdf();
    const printed = await page.evaluate(
      () => (window as unknown as { __printed?: string }).__printed,
    );

    expect(printed).toContain("Only loaded rows are printed");
    expect(printed).toContain("Actor 1");
    // The snapshot is made from the loaded rows: no print or export query, and no page beyond the ones read.
    const after = await queries(page);
    expect(after.filter((q) => q.purpose !== "screen")).toEqual([]);
    expect(after).toHaveLength(before.length);
  });
});

test.describe("cursor paging (audit-table), CSV export", () => {
  test("exports every row up to the end with purpose export, following the cursors", async ({
    page,
  }) => {
    await open(page, { cursor: "paged", csvExport: "1" }, { rows: 250 });
    const table = block(page, "audit-table");
    await expect(scrollerOf(page).getByText("Actor 1", { exact: true })).toBeVisible();
    const before = (await queries(page)).length;

    const file = await download(page, () =>
      table.getByRole("button", { name: /Export CSV/ }).click(),
    );
    expect(file.filename).toBe("Audit log (cursor paging).csv");
    const lines = file.bytes.toString("utf8").split("\r\n");
    expect(lines[0]).toBe("﻿Seq,Actor,Action,At");
    // header + 250 rows + the empty piece after the last line break
    expect(lines).toHaveLength(252);
    expect(lines[250]).toContain("Actor 250");

    const exported = (await queries(page)).slice(before).filter((q) => q.purpose === "export");
    expect(exported).toHaveLength(3);
    expect(exported[0]!.cursor).toBeUndefined();
    expect(new Set(exported.slice(1).map((q) => q.cursor)).size).toBe(2);
  });
});

test.describe("transform.pick (late-only)", () => {
  test("CSV export follows the transform: the picked columns and the rows it keeps", async ({
    page,
  }) => {
    await page.goto(`${e2eUrl(SAMPLE)}&csvExport=1`);
    await ready(page);
    const file = await download(page, () =>
      block(page, "late-only")
        .getByRole("button", { name: /Export CSV/ })
        .click(),
    );
    expect(file.bytes.toString("utf8")).toBe(
      "\uFEFFSite,Sales,Status\r\nSouth Plant,800,late\r\nHill,400,late\r\n",
    );
  });

  test("shows only the picked columns, the late rows by sales, descending", async ({ page }) => {
    await page.goto(e2eUrl(SAMPLE));
    await ready(page);
    const table = block(page, "late-only");
    // The sort of the transform is the starting sort of the table (the sales header carries its arrow).
    await expect(table.locator("thead th")).toHaveText([/^Site$/, /^Sales/, /^Status$/]);
    await expect(table.locator("thead th").nth(1)).toHaveAttribute("aria-sort", "descending");
    const rows = table.locator("tbody tr");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0).locator("td")).toHaveText(["South Plant", "$800", "late"]);
    await expect(rows.nth(1).locator("td")).toHaveText(["Hill", "$400", "late"]);
  });
});
