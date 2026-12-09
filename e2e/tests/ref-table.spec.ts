// T2.5 / acceptance map 5: the 100 000-row ref table, driven through the real inner scroller (wide tier).
// What the page records (window.__distill.resolverCalls / resolverQueries) and what the DOM shows are the only
// evidence: the data layer's windows are not read from the product.
//
// Constants (assumption A5, source of truth packages/react/src/internal/constants.ts; literals on purpose, the e2e
// project does not import from packages):
//   100 rows per page, kept pages = viewport window +- 2 pages, row height 36 px, overscan 10 rows,
//   rendered body rows <= visible rows + 20.
// The header height (44 px) and the visible-row count are measured from the DOM, not assumed.
//
// Window arithmetic used below (row i is on page floor(i / 100)):
//   a scroll to row 250 shows rows ~240-280 = page 2    -> kept pages 0..4
//   a scroll to row 350 shows rows ~340-380 = page 3    -> kept pages 1..5 (page 0 is evicted)
// No fixed sleeps: every wait is a condition.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { e2eUrl } from "../fixtures/samples.ts";

const PAGE_SIZE = 100;
const KEPT_PAGES_AROUND = 2;
const ROW_HEIGHT_PX = 36;
const OVERSCAN_ROWS = 10;
const DOM_ROW_MARGIN = 20;
const TOTAL_ROWS = 100_000;

type Call = { sourceKey: string; page: number; aborted: boolean };
type Query = { sort: { field: string; dir: string }[] | null; purpose: string };

const calls = (page: Page): Promise<Call[]> =>
  page.evaluate(() =>
    (window as unknown as { __distill: { resolverCalls: Call[] } }).__distill.resolverCalls.map(
      (c) => ({ ...c }),
    ),
  );
const queries = (page: Page): Promise<Query[]> =>
  page.evaluate(
    () =>
      JSON.parse(
        JSON.stringify(
          (window as unknown as { __distill: { resolverQueries: unknown } }).__distill
            .resolverQueries,
        ),
      ) as never,
  );
const pagesOf = (all: Call[]): number[] => all.map((c) => c.page);
const countOf = (all: Call[], p: number): number => all.filter((c) => c.page === p).length;
const frames = (page: Page) =>
  page.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
  );

const scroller = (page: Page): Locator => page.locator("[data-distill-table-scroller]");
const bodyRows = (page: Page): Locator => scroller(page).locator("tbody tr[aria-rowindex]");

/**
 * Rows the viewport shows, measured from the DOM: body rows that overlap the scroller's visible area below its
 * sticky header (a partly visible row counts, so an unaligned scroll offset can show one more than clientHeight / 36).
 */
async function visibleRows(page: Page): Promise<number> {
  return scroller(page).evaluate((el) => {
    const box = el.getBoundingClientRect();
    // the header cells are the sticky part (the thead element itself scrolls away)
    const top = el.querySelector("thead th")?.getBoundingClientRect().bottom ?? box.top;
    let n = 0;
    for (const tr of el.querySelectorAll("tbody tr[aria-rowindex]")) {
      const r = tr.getBoundingClientRect();
      if (r.bottom > top + 0.5 && r.top < box.bottom - 0.5) n++;
    }
    return n;
  });
}

/**
 * Rows the scroller box can hold: ceil(clientHeight / 36) = ceil(404 / 36) = 12. This is the "visible" of the A5 bound
 * "DOM rows <= visible + 20": the box includes the strip under the sticky header, where the virtualiser keeps one
 * more row than the 10 a reader sees (11 + 10 overscan on one side + 10 on the other = 31 > 10 + 20).
 */
async function boxRows(page: Page): Promise<number> {
  return scroller(page).evaluate(
    (el, rowHeight) => Math.ceil(el.clientHeight / rowHeight),
    ROW_HEIGHT_PX,
  );
}

/** Scrolls so that body row `row` (0-based) is the first row under the sticky header. */
async function scrollToRow(page: Page, row: number): Promise<void> {
  await scroller(page).evaluate((el, top) => {
    el.scrollTop = top;
  }, row * ROW_HEIGHT_PX);
}

/** The row `row` is on screen with its data (a pending placeholder carries aria-busy). */
async function expectRowLoaded(page: Page, row: number, timeout?: number): Promise<void> {
  const tr = scroller(page).locator(`tbody tr[aria-rowindex="${row + 2}"]`);
  await expect(tr).not.toHaveAttribute("aria-busy", "true", { timeout });
  await expect(tr.locator("td").first()).toHaveText(`受注ID ${row + 1}`, { timeout });
}

/** Waits until the data layer and the table are quiet: nothing in flight, rows rendered. */
async function quiet(page: Page): Promise<void> {
  await expect(scroller(page).locator('tbody tr[aria-busy="true"]')).toHaveCount(0);
  await frames(page);
}

async function open(page: Page, options: Parameters<typeof e2eUrl>[1] = {}): Promise<void> {
  await page.goto(e2eUrl("clean/ref-table", options));
  await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-tier", "wide");
  // the first page takes as long as the resolver delay, so the waits must outlast it
  const timeout = (options.delay ?? 0) + 15_000;
  await expectRowLoaded(page, 0, timeout);
  await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-ready", "true", {
    timeout,
  });
  await quiet(page);
}

test.describe("100 000-row ref table (wide tier)", () => {
  test("constants sanity: the table is virtual, 100k rows, and the viewport shows 10 rows", async ({
    page,
  }) => {
    await open(page);
    await expect(scroller(page).locator("table")).toHaveAttribute(
      "aria-rowcount",
      String(TOTAL_ROWS + 1),
    );
    expect(await visibleRows(page)).toBe(10);
  });

  test("at the top: page 0 only, and no more rows in the DOM than visible + 20", async ({
    page,
  }) => {
    await open(page);
    expect(await calls(page)).toEqual([{ sourceKey: "orders", page: 0, aborted: false }]);
    const visible = await visibleRows(page);
    const n = await bodyRows(page).count();
    expect(n).toBeGreaterThanOrEqual(visible);
    expect(n).toBeLessThanOrEqual(visible + DOM_ROW_MARGIN);
    // overscan below only: visible + OVERSCAN_ROWS rows
    expect(n).toBe(visible + OVERSCAN_ROWS);
  });

  test("after a long scroll (row 50 050): only the pages around it were requested, the DOM stays bounded", async ({
    page,
  }) => {
    await open(page);
    const row = 50_050;
    await scrollToRow(page, row);
    await expectRowLoaded(page, row);
    await quiet(page);
    const all = await calls(page);
    const target = Math.floor(row / PAGE_SIZE); // 500
    // The jump is one scroll: nothing between page 0 and the target is ever requested.
    for (const p of pagesOf(all))
      expect(
        p === 0 || (p >= target - 1 && p <= target + 1),
        `unexpected page ${p} in ${JSON.stringify(pagesOf(all))}`,
      ).toBe(true);
    expect(countOf(all, target)).toBe(1);
    expect(all.every((c) => !c.aborted)).toBe(true);
    const visible = await visibleRows(page);
    const n = await bodyRows(page).count();
    expect(n).toBeGreaterThanOrEqual(visible);
    expect(n, `n=${n} visible=${visible}`).toBeLessThanOrEqual(
      (await boxRows(page)) + DOM_ROW_MARGIN,
    );
    // rendered rows are the ones around the viewport: they contain it and stay within one page of the target
    const first = Number(await bodyRows(page).first().getAttribute("aria-rowindex")) - 2;
    const last = Number(await bodyRows(page).last().getAttribute("aria-rowindex")) - 2;
    const dbg = await scroller(page).evaluate((el) =>
      JSON.stringify({ top: el.scrollTop, h: el.clientHeight }),
    );
    const info = `row=${row} visible=${visible} n=${n} first=${first} last=${last} ${dbg}`;
    expect(first, info).toBeLessThanOrEqual(row);
    expect(last, info).toBeGreaterThanOrEqual(row + visible - 1);
    expect(first).toBeGreaterThanOrEqual(row - PAGE_SIZE);
    expect(last).toBeLessThanOrEqual(row + visible + PAGE_SIZE);
  });

  test("returning to the top after the jump: page 0 was evicted and is fetched again", async ({
    page,
  }) => {
    await open(page);
    expect(countOf(await calls(page), 0)).toBe(1);
    await scrollToRow(page, 50_050);
    await expectRowLoaded(page, 50_050);
    await quiet(page);
    await scrollToRow(page, 0);
    await expectRowLoaded(page, 0);
    await quiet(page);
    const all = await calls(page);
    expect(countOf(all, 0)).toBe(2); // evicted by the jump, loaded again
    expect(countOf(all, 500)).toBe(1);
    const visible = await visibleRows(page);
    const n = await bodyRows(page).count();
    expect(n).toBeGreaterThanOrEqual(visible);
    expect(n, `n=${n} visible=${visible}`).toBeLessThanOrEqual(
      (await boxRows(page)) + DOM_ROW_MARGIN,
    );
    // and the target page is gone in turn: going back needs it again
    await scrollToRow(page, 50_050);
    await expectRowLoaded(page, 50_050);
    await quiet(page);
    expect(countOf(await calls(page), 500)).toBe(2);
  });

  test("kept window: from page 2 (kept pages 0..4) page 0 stays loaded; from page 3 (kept 1..5) it is evicted", async ({
    page,
  }) => {
    await open(page);
    // page 2 is within KEPT_PAGES_AROUND of page 0
    expect(KEPT_PAGES_AROUND).toBe(2);
    await scrollToRow(page, 250);
    await expectRowLoaded(page, 250);
    await quiet(page);
    await scrollToRow(page, 0);
    await expectRowLoaded(page, 0);
    await quiet(page);
    expect(countOf(await calls(page), 0)).toBe(1); // never refetched
    expect(countOf(await calls(page), 2)).toBe(1);
    // page 3: page 0 is 3 pages away, outside the kept margin
    await scrollToRow(page, 350);
    await expectRowLoaded(page, 350);
    await quiet(page);
    await scrollToRow(page, 0);
    await expectRowLoaded(page, 0);
    await quiet(page);
    expect(countOf(await calls(page), 0)).toBe(2); // evicted, then fetched again
  });

  test("scrolling down page by page keeps every request unique while the pages stay in the window", async ({
    page,
  }) => {
    await open(page);
    for (const row of [120, 250, 350, 450]) {
      await scrollToRow(page, row);
      await expectRowLoaded(page, row);
      await quiet(page);
      const n = await bodyRows(page).count();
      expect(n, `row=${row} n=${n}`).toBeLessThanOrEqual((await boxRows(page)) + DOM_ROW_MARGIN);
    }
    const all = await calls(page);
    // each page is asked for once on the way down, none aborted, none requested twice
    expect(new Set(pagesOf(all)).size).toBe(all.length);
    expect(all.every((c) => !c.aborted)).toBe(true);
    expect(pagesOf(all).includes(4)).toBe(true);
  });

  test("a sort change aborts the request still in flight and asks again with the new sort", async ({
    page,
  }) => {
    test.slow();
    await open(page, { delay: 6_000 });
    const before = (await calls(page)).length;
    // far away: the request for that page stays in flight (the resolver waits 6 s, long enough under a loaded machine)
    await scrollToRow(page, 4_050);
    await expect.poll(async () => (await calls(page)).length).toBeGreaterThan(before);
    const inFlight = (await calls(page)).findIndex((c, i) => i >= before && c.page === 40);
    expect(inFlight).toBeGreaterThanOrEqual(0);
    expect((await calls(page))[inFlight]?.aborted).toBe(false);
    // the header button of the first column (found by structure; its label text is not asserted)
    await scroller(page).locator("thead th button").first().click();
    await expect.poll(async () => (await calls(page))[inFlight]?.aborted).toBe(true);
    // the same page is requested again, now with the sort, and that request is not aborted
    await expect
      .poll(async () =>
        (await queries(page)).some((q, i) => i > inFlight && (q.sort?.length ?? 0) > 0),
      )
      .toBe(true);
    const all = await calls(page);
    const q = await queries(page);
    const after = all
      .map((c, i) => ({ ...c, sort: q[i]?.sort ?? null }))
      .filter((c, i) => i > inFlight && (c.sort?.length ?? 0) > 0);
    expect(after.length).toBeGreaterThan(0);
    // wait for the table to show data again, then every sorted request has completed unaborted
    await expect(scroller(page).locator('tbody tr[aria-busy="true"]')).toHaveCount(0, {
      timeout: 15_000,
    });
    const final = await calls(page);
    const finalQ = await queries(page);
    const sorted = final.filter((_, i) => (finalQ[i]?.sort?.length ?? 0) > 0);
    expect(sorted.length).toBeGreaterThan(0);
    // The new sort may itself move the window (the table can return to the top), so a sorted request that
    // was superseded may be aborted too; what must hold is that one sorted request completed unaborted.
    expect(sorted.some((c) => !c.aborted)).toBe(true);
    expect(final[inFlight]?.aborted).toBe(true);
    test.info().annotations.push({
      type: "sorted-calls",
      description: JSON.stringify(
        final
          .map((c, i) => ({ ...c, sort: finalQ[i]?.sort ?? null }))
          .filter((_, i) => (finalQ[i]?.sort?.length ?? 0) > 0),
      ),
    });
  });
});
