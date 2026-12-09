// Table block (T1.8). Specs locate things by role, [data-distill-block], aria-* and the window.__distill probe.
// They run against the real renderer, data layer, readiness, formatters and tier measurement.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { DOM_ROW_MARGIN, ROW_HEIGHT_PX } from "../../packages/react/src/internal/constants.ts";
import { SCROLLER_MAX_HEIGHT_PX } from "../../packages/react/src/blocks/table/constants.ts";
import { e2eUrl } from "../fixtures/samples.ts";

const EVIDENCE = join(import.meta.dirname, "../../.devflow/evidence");
const MODES = ["dashboard", "report"] as const;
const WIDTHS = [390, 1280] as const;
const SETTLED = "data-distill-settled";

const block = (page: Page, id: string) => page.locator(`[data-distill-block="${id}"]`);
const visibleRows = (clientHeight: number) => Math.ceil(clientHeight / ROW_HEIGHT_PX);

/** Opens the page and waits for data-distill-ready: with the real readiness that means every block settled. */
async function open(
  page: Page,
  sample: string,
  options: Parameters<typeof e2eUrl>[1],
  viewportWidth: number,
) {
  await setViewportAndGo(page, sample, options, viewportWidth);
  await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-ready", "true");
}

async function setViewportAndGo(
  page: Page,
  sample: string,
  options: Parameters<typeof e2eUrl>[1],
  viewportWidth: number,
) {
  await page.setViewportSize({ width: viewportWidth, height: 800 });
  await page.goto(e2eUrl(sample, { width: viewportWidth, ...options }));
}

/** window.__distill (apps/playground/src/e2e/main.tsx), reduced to what this spec reads. */
async function probe(page: Page) {
  return page.evaluate(() => {
    const p = (
      window as unknown as {
        __distill?: { ready: boolean; events: unknown[]; resolverCalls: unknown[] };
      }
    ).__distill;
    return {
      ready: p?.ready ?? false,
      events: p?.events.length ?? 0,
      resolverCalls: p?.resolverCalls.length ?? 0,
    };
  });
}

async function pageOverflowX(page: Page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

// ---------------------------------------------------------------------------------------
// Inline table (kpi-dashboard "detail": 12 rows, props.columns, defaultSort month desc)
// ---------------------------------------------------------------------------------------

for (const mode of MODES) {
  for (const width of WIDTHS) {
    test.describe(`inline table, ${mode}, ${width}px`, () => {
      test.beforeEach(async ({ page }) => {
        await open(page, "clean/kpi-dashboard", { mode }, width);
      });

      test("columns, rows, settle and the initial sort", async ({ page }) => {
        const table = block(page, "detail");
        await expect(table.locator("table")).toBeVisible();
        await expect(table.locator("thead th")).toHaveCount(4); // props.columns
        await expect(table.locator("tbody tr")).toHaveCount(12); // all rows, no virtualiser
        await expect(table.locator("tbody tr[aria-rowindex]")).toHaveCount(0);
        await expect(table.locator(`[${SETTLED}]`)).toHaveAttribute(SETTLED, "success");
        // defaultSort: month desc, nothing else sorted
        await expect(table.locator('thead th[aria-sort="descending"]')).toHaveCount(1);
        await expect(table.locator('thead th[aria-sort="none"]')).toHaveCount(3);
      });

      test("rows have a fixed height and never wrap", async ({ page }) => {
        const rows = block(page, "detail").locator("tbody tr");
        const heights = await rows.evaluateAll((els) =>
          els.map((el) => el.getBoundingClientRect().height),
        );
        for (const h of heights) expect(Math.abs(h - ROW_HEIGHT_PX)).toBeLessThanOrEqual(1);
      });

      test("header click cycles asc -> desc -> none and moves aria-sort to that column only", async ({
        page,
      }) => {
        const table = block(page, "detail");
        const headers = table.locator("thead th");
        const salesButton = headers.nth(1).getByRole("button");
        await salesButton.click();
        await expect(headers.nth(1)).toHaveAttribute("aria-sort", "ascending");
        await expect(
          table.locator('thead th[aria-sort="ascending"], thead th[aria-sort="descending"]'),
        ).toHaveCount(1);
        await expect(headers.nth(0)).toHaveAttribute("aria-sort", "none");
        await salesButton.click();
        await expect(headers.nth(1)).toHaveAttribute("aria-sort", "descending");
        await salesButton.click();
        await expect(headers.nth(1)).toHaveAttribute("aria-sort", "none");
        await expect(table.locator('thead th[aria-sort="none"]')).toHaveCount(4);
      });

      test("keyboard: Tab reaches the header buttons in order; Enter and Space sort", async ({
        page,
      }) => {
        const table = block(page, "detail");
        const buttons = table.locator("thead th").getByRole("button");
        await buttons.nth(0).focus();
        await page.keyboard.press("Tab");
        await expect(buttons.nth(1)).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(table.locator("thead th").nth(1)).toHaveAttribute("aria-sort", "ascending");
        await page.keyboard.press("Tab");
        await expect(buttons.nth(2)).toBeFocused();
        await page.keyboard.press("Space");
        await expect(table.locator("thead th").nth(2)).toHaveAttribute("aria-sort", "ascending");
        await expect(table.locator("thead th").nth(1)).toHaveAttribute("aria-sort", "none");
      });

      test("header buttons are at least 44px tall; the scroll region is focusable", async ({
        page,
      }) => {
        const table = block(page, "detail");
        const heights = await table
          .locator("thead th button")
          .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
        for (const h of heights) expect(h).toBeGreaterThanOrEqual(44);
        await expect(table.locator("[data-distill-table-scroller]")).toHaveAttribute(
          "tabindex",
          "0",
        );
      });

      test("the page never overflows horizontally; the table has no inner vertical scroll", async ({
        page,
      }) => {
        expect(await pageOverflowX(page)).toBeLessThanOrEqual(0);
        const scroller = block(page, "detail").locator("[data-distill-table-scroller]");
        const { sh, ch, sw, cw } = await scroller.evaluate((el) => ({
          sh: el.scrollHeight,
          ch: el.clientHeight,
          sw: el.scrollWidth,
          cw: el.clientWidth,
        }));
        expect(sh).toBeLessThanOrEqual(ch + 1);
        // 4 columns of at least 120px do not fit in a 390px page: the table scrolls inside the block
        if (width === 390) expect(sw).toBeGreaterThan(cw);
      });

      test("screenshot", async ({ page }) => {
        mkdirSync(EVIDENCE, { recursive: true });
        await block(page, "detail").screenshot({
          path: join(EVIDENCE, `table-inline-${mode}-${width}.png`),
        });
      });
    });
  }
}

test.describe("inline table, print target", () => {
  for (const width of WIDTHS) {
    test(`native table with a header, no sort UI, ready (${width}px)`, async ({ page }) => {
      await open(page, "clean/kpi-dashboard", { mode: "report", target: "print" }, width);
      const table = block(page, "detail");
      await expect(table.locator("table > thead")).toHaveCount(1);
      await expect(table.locator("tbody tr")).toHaveCount(12);
      await expect(table.getByRole("button")).toHaveCount(0);
      await expect(table.locator("[aria-sort]")).toHaveCount(0);
      await expect(table.locator("[data-distill-table-scroller]")).toHaveCount(0);
      await expect(table.locator(`[${SETTLED}]`)).toHaveAttribute(SETTLED, "success");
      expect((await probe(page)).ready).toBe(true);
      // the browser repeats the header on every page and keeps rows whole
      const css = await table.evaluate((el) => ({
        thead: getComputedStyle(el.querySelector("thead") as Element).display,
        rowBreak: getComputedStyle(el.querySelector("tbody tr") as Element).breakInside,
      }));
      expect(css).toEqual({ thead: "table-header-group", rowBreak: "avoid" });
      mkdirSync(EVIDENCE, { recursive: true });
      await table.screenshot({ path: join(EVIDENCE, `table-inline-print-${width}.png`) });
    });
  }
});

// ---------------------------------------------------------------------------------------
// Ref table (clean/ref-table: "orders-table", 100k rows served by the mock resolver)
// ---------------------------------------------------------------------------------------

test("ref table: a skeleton while the first page loads; the page is ready only after the table settled", async ({
  page,
}) => {
  await setViewportAndGo(page, "clean/ref-table", { delay: 3000 }, 1280);
  const root = page.locator("[data-distill-root]");
  const table = block(page, "orders-table");
  await expect(table.locator('[role="status"][aria-busy="true"]')).toBeVisible();
  await expect(table.locator("table")).toHaveCount(0);
  await expect(table.locator(`[${SETTLED}]`)).toHaveCount(0);
  await expect(table).toHaveAttribute("data-distill-status", "pending");
  await expect(root).not.toHaveAttribute("data-distill-ready", "true"); // the ref table has not settled
  await expect(root).toHaveAttribute("data-distill-ready", "true", { timeout: 15_000 });
  // ready came after the table settled, with no error
  await expect(table.locator(`[${SETTLED}]`)).toHaveAttribute(SETTLED, "success");
  await expect(table).toHaveAttribute("data-distill-status", "success");
  await expect(root).toHaveAttribute("data-distill-errors", "0");
  await expect(table.locator('[role="status"][aria-busy="true"]')).toHaveCount(0);
});

test("ref table with no rows: the empty message, settled empty, the page ready", async ({
  page,
}) => {
  await open(page, "clean/ref-table", { rows: 0 }, 1280);
  const table = block(page, "orders-table");
  await expect(table.locator("table")).toHaveCount(0);
  await expect(table.locator(`[${SETTLED}]`)).toHaveAttribute(SETTLED, "empty");
  await expect(table).toHaveAttribute("data-distill-status", "empty");
  await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-errors", "0");
});

// Both samples have an "orders-table" ref table: clean/ref-table and clean/monthly-report (report mode first).
const REF_SAMPLES = ["clean/ref-table", "clean/monthly-report"] as const;

for (const mode of MODES) {
  test.describe(`ref table, ${mode}, 1280px`, () => {
    for (const sample of REF_SAMPLES) {
      test(`rendered rows stay within visible + DOM_ROW_MARGIN (100k rows, ${sample}), last rows reachable, no errors`, async ({
        page,
      }) => {
        const errors: string[] = [];
        page.on("pageerror", (e) => errors.push(String(e)));
        await open(page, sample, { mode, rows: 100_000 }, 1280);
        const table = block(page, "orders-table");
        const scroller = table.locator("[data-distill-table-scroller]");
        await expect(table.locator("tbody tr[aria-rowindex]").first()).toBeVisible();
        await expect(table.locator("table")).toHaveAttribute("aria-rowcount", "100001");
        await expect(table.locator(`[${SETTLED}]`)).toHaveAttribute(SETTLED, "success");
        const clientHeight = await scroller.evaluate((el) => el.clientHeight);
        const bound = visibleRows(clientHeight) + DOM_ROW_MARGIN;
        for (const top of [0, 1000 * ROW_HEIGHT_PX + 18, 50_000 * ROW_HEIGHT_PX + 7]) {
          await scroller.evaluate((el, t) => (el.scrollTop = t), top);
          const wantFirst = Math.floor(top / ROW_HEIGHT_PX) + 2;
          await expect
            .poll(async () => table.locator(`tbody tr[aria-rowindex="${wantFirst}"]`).count())
            .toBeGreaterThan(0);
          expect(await table.locator("tbody tr[aria-rowindex]").count()).toBeLessThanOrEqual(bound);
        }
        // the end of the list
        await scroller.evaluate((el) => (el.scrollTop = el.scrollHeight));
        await expect(table.locator('tbody tr[aria-rowindex="100001"]')).toHaveCount(1);
        expect(await table.locator("tbody tr[aria-rowindex]").count()).toBeLessThanOrEqual(bound);
        await expect(table.locator('tbody tr[aria-rowindex="100001"] td').first()).not.toBeEmpty();
        expect(errors).toEqual([]);
        expect((await probe(page)).events).toBe(0);
        mkdirSync(EVIDENCE, { recursive: true });
        await table.screenshot({
          path: join(EVIDENCE, `table-ref-${sample.replace("clean/", "")}-${mode}-1280.png`),
        });
      });
    }

    test(`sort: a header click changes aria-sort and calls the resolver again`, async ({
      page,
    }) => {
      await open(page, "clean/ref-table", { mode, rows: 100_000 }, 1280);
      const table = block(page, "orders-table");
      await expect(table.locator(`[${SETTLED}]`)).toHaveAttribute(SETTLED, "success");
      // defaultSort: orderedAt desc (the 5th column)
      await expect(table.locator("thead th").nth(4)).toHaveAttribute("aria-sort", "descending");
      const before = (await probe(page)).resolverCalls;
      await table.locator("thead th").nth(3).getByRole("button").click();
      await expect(table.locator("thead th").nth(3)).toHaveAttribute("aria-sort", "ascending");
      await expect(table.locator("thead th").nth(4)).toHaveAttribute("aria-sort", "none");
      await expect.poll(async () => (await probe(page)).resolverCalls).toBeGreaterThan(before);
      await expect(table.locator(`[${SETTLED}]`)).toHaveAttribute(SETTLED, "success");
    });
  });
}

test.describe("ref table, narrow (390px)", () => {
  // Fix round 2 (option A): the narrow tier scrolls inside the block like wide (no page-height paging).
  test(`inner vertical scroll: bounded block, rows stay within the bound, the table also scrolls horizontally`, async ({
    page,
  }) => {
    await open(page, "clean/ref-table", { mode: "dashboard", rows: 100_000 }, 390);
    const table = block(page, "orders-table");
    const scroller = table.locator("[data-distill-table-scroller]");
    await expect(page.locator("[data-distill-root]")).toHaveAttribute(
      "data-distill-tier",
      "narrow",
    ); // the real tier measurement
    await expect(table.locator("tbody tr[aria-rowindex]").first()).toBeVisible();
    const dims = await scroller.evaluate((el) => ({
      sh: el.scrollHeight,
      ch: el.clientHeight,
      sw: el.scrollWidth,
      cw: el.clientWidth,
      oy: getComputedStyle(el).overflowY,
    }));
    expect(dims.oy).toBe("auto");
    expect(dims.sh).toBeGreaterThan(dims.ch); // a real vertical scroll container: 100k virtual rows inside it
    expect(dims.ch).toBeLessThanOrEqual(SCROLLER_MAX_HEIGHT_PX);
    expect(dims.sw).toBeGreaterThan(dims.cw); // 5 columns do not fit in 390px: horizontal scroll inside the block
    expect(await pageOverflowX(page)).toBeLessThanOrEqual(0);
    // the document does not grow with the rows (390px, 100k rows): far below 100k x the row height
    const docHeight = await page.evaluate(() => document.documentElement.scrollHeight);
    expect(docHeight).toBeLessThan(3000);
    const bound = visibleRows(dims.ch) + DOM_ROW_MARGIN;
    expect(await table.locator("tbody tr[aria-rowindex]").count()).toBeLessThanOrEqual(bound);
    // scroll the block to the end, not the page
    await scroller.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await expect(table.locator('tbody tr[aria-rowindex="100001"]')).toHaveCount(1);
    expect(await table.locator("tbody tr[aria-rowindex]").count()).toBeLessThanOrEqual(bound);
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThan(3000);
    mkdirSync(EVIDENCE, { recursive: true });
    await page.screenshot({ path: join(EVIDENCE, "table-ref-narrow-390.png") });
  });
});

test.describe("ref table, print target", () => {
  test(`native table with a header and the 「他 N 件」 line (maxRows 200 of 100000)`, async ({
    page,
  }) => {
    await open(page, "clean/ref-table", { mode: "report", target: "print", rows: 100_000 }, 1280);
    const table = block(page, "orders-table");
    await expect(table.locator("table > thead")).toHaveCount(1);
    await expect(table.locator("tbody tr")).toHaveCount(200);
    await expect(table.getByRole("button")).toHaveCount(0);
    // the omitted count goes through format.number (digit grouping of the document locale)
    await expect(table).toContainText("99,800");
    await expect(table.locator(`[${SETTLED}]`)).toHaveAttribute(SETTLED, "success");
    expect((await probe(page)).ready).toBe(true);
    mkdirSync(EVIDENCE, { recursive: true });
    await table.screenshot({ path: join(EVIDENCE, "table-ref-print-1280.png") });
  });
});

test("monthly-report: the ref table renders in report mode without breaking the page", async ({
  page,
}) => {
  await open(page, "clean/monthly-report", { mode: "report", delay: 3000 }, 1280);
  await expect(block(page, "orders-table")).toBeVisible();
  expect(await pageOverflowX(page)).toBeLessThanOrEqual(0);
});

// ---------------------------------------------------------------------------------------
// Narrow tier with a host scroll container whose element attaches after the first render.
// Host page: apps/playground/e2e-scroll.html (scrollElement is null first, then the container).
// ---------------------------------------------------------------------------------------

test.describe("ref table, narrow (390px), host scrollElement attached late", () => {
  test("the table waits for the container, then virtualizes inside it instead of falling back", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("/e2e-scroll.html?rows=100000&viewportHeight=500");
    const root = page.locator("[data-distill-root]");
    const host = page.getByTestId("host-scroller");
    const table = block(page, "orders-table");
    await page.waitForFunction(
      () =>
        typeof (window as unknown as { __attachScroll?: unknown }).__attachScroll === "function",
    );

    // 1+2. Wait until the table is waiting, and attach the element in the SAME page task. Waiting = the first page has
    // come back (the page counts resolver results) and the block still shows its loading placeholder with no rows
    // (the narrow tier holds the table back, `Loading`, until the host element is there). The grace is 1 s from the
    // moment the data lands, so no Playwright round trip or assertion may sit between seeing this and attaching. The
    // page records the ready attribute at that moment; the assertions run afterwards.
    const waited = await page.evaluate(
      () =>
        new Promise<{ attached: boolean; ready: string | null; seen: string }>((resolve) => {
          const w = window as unknown as { __attachScroll: () => void; __resolved?: number };
          const deadline = performance.now() + 10_000;
          let settledFrames = 0;
          const tick = () => {
            const el = document.querySelector('[data-distill-block="orders-table"]');
            const rootEl = document.querySelector("[data-distill-root]");
            const tier = rootEl?.getAttribute("data-distill-tier") ?? null;
            const state = {
              resolved: w.__resolved ?? 0,
              tier,
              busy: !!el?.querySelector('[aria-busy="true"]'),
              rows: el?.querySelectorAll("tbody tr").length ?? 0,
              ownScroller: !!el?.querySelector("[data-distill-table-scroller]"),
            };
            const waiting =
              state.resolved > 0 &&
              tier === "narrow" &&
              state.busy &&
              state.rows === 0 &&
              !state.ownScroller;
            settledFrames = waiting ? settledFrames + 1 : 0;
            if (settledFrames >= 2) {
              // two frames in a row: the data commit has happened, the loading placeholder is the waiting state
              const ready = rootEl?.getAttribute("data-distill-ready") ?? null;
              w.__attachScroll();
              resolve({ attached: true, ready, seen: JSON.stringify(state) });
            } else if (performance.now() > deadline)
              resolve({ attached: false, ready: null, seen: JSON.stringify(state) });
            else requestAnimationFrame(tick);
          };
          tick();
        }),
    );
    // a named failure (with the last state seen) instead of a bare timeout when the table never waits
    expect(
      waited.attached,
      `the table never reached the waiting state; last seen ${waited.seen}`,
    ).toBe(true);
    expect(waited.ready).not.toBe("true"); // the ready signal is held back while the table waits
    // attached after the first render (no remount): rows appear and the table settles
    await expect(table.locator("tbody tr[aria-rowindex]").first()).toBeVisible();
    await expect(root).toHaveAttribute("data-distill-ready", "true");

    // 3. the host container scrolls vertically; the table's own scroller does not (it only scrolls sideways)
    const dims = await page.evaluate(() => {
      const hostEl = document.querySelector('[data-testid="host-scroller"]') as HTMLElement;
      const own = document.querySelector(
        '[data-distill-block="orders-table"] [data-distill-table-scroller]',
      ) as HTMLElement | null;
      return {
        hostSh: hostEl.scrollHeight,
        hostCh: hostEl.clientHeight,
        own: own ? { sh: own.scrollHeight, ch: own.clientHeight } : null,
      };
    });
    // the table's own scroller carries the sideways scroll, so it must exist; a named failure instead of a TypeError in the page
    expect(
      dims.own,
      "the table has no own scroller ([data-distill-table-scroller]) in the orders-table block",
    ).not.toBeNull();
    expect(dims.hostSh).toBeGreaterThan(dims.hostCh); // 100k virtual rows live in the host container
    expect(dims.own?.sh).toBeLessThanOrEqual(dims.own?.ch ?? -1); // not the fallback: no inner vertical scroller in the block
    const bound = visibleRows(dims.hostCh) + DOM_ROW_MARGIN;
    expect(await table.locator("tbody tr[aria-rowindex]").count()).toBeLessThanOrEqual(bound);

    // 4. scrolling the container, not the window, renders the last rows
    await host.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await expect(table.locator('tbody tr[aria-rowindex="100001"]')).toHaveCount(1);
    expect(await table.locator("tbody tr[aria-rowindex]").count()).toBeLessThanOrEqual(bound);
    expect(await host.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });
});
