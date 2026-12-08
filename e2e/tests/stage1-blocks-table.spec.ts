// Table block (T1.8). Specs locate things by role, [data-distill-block], aria-* and the window.__distill probe.
// Tests marked fixme need the real data layer / readiness / tier measurement (T1.4, T1.3, T1.2) and are
// proven at the integration checkpoint (T1.13); the block is exercised against a simulated data layer before that.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { DOM_ROW_MARGIN, ROW_HEIGHT_PX } from "../../packages/react/src/internal/constants.ts";
import { e2eUrl } from "../fixtures/samples.ts";

const EVIDENCE = join(import.meta.dirname, "../../.devflow/evidence");
const MODES = ["dashboard", "report"] as const;
const WIDTHS = [390, 1280] as const;
const SETTLED = "data-distill-settled";

const block = (page: Page, id: string) => page.locator(`[data-distill-block="${id}"]`);
const visibleRows = (clientHeight: number) => Math.ceil(clientHeight / ROW_HEIGHT_PX);

// The stub formatter (T1.5 replaces it) throws for `format: { style: "currency" }` without meta.currency,
// which crashes every page that formats such a cell. Only that known stub symptom turns a test into fixme.
const STUB_FORMATTER_ERROR = /Currency code is required with currency style/;

async function open(page: Page, sample: string, options: Parameters<typeof e2eUrl>[1], viewportWidth: number) {
  // A page-level crash (pageerror) and a block-level crash caught by an error boundary (React logs it as a console error).
  const pageErrors: string[] = [];
  page.on("pageerror", (e) => pageErrors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") pageErrors.push(m.text());
  });
  await page.setViewportSize({ width: viewportWidth, height: 800 });
  await page.goto(e2eUrl(sample, { width: viewportWidth, ...options }));
  try {
    await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-ready", "true");
    // With an error boundary the page is ready but the table block shows a fallback.
    if (pageErrors.some((m) => STUB_FORMATTER_ERROR.test(m))) throw new Error(`the stub formatter threw: ${pageErrors.join(" | ")}`);
  } catch (error) {
    test.fixme(pageErrors.some((m) => STUB_FORMATTER_ERROR.test(m)), "the stub formatter throws for currency without meta.currency (needs T1.5)");
    throw error;
  }
}

/** window.__distill (apps/playground/src/e2e/main.tsx), reduced to what this spec reads. */
async function probe(page: Page) {
  return page.evaluate(() => {
    const p = (window as unknown as { __distill?: { ready: boolean; events: unknown[]; resolverCalls: unknown[] } }).__distill;
    return { ready: p?.ready ?? false, events: p?.events.length ?? 0, resolverCalls: p?.resolverCalls.length ?? 0 };
  });
}

async function pageOverflowX(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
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
        const heights = await rows.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
        for (const h of heights) expect(Math.abs(h - ROW_HEIGHT_PX)).toBeLessThanOrEqual(1);
      });

      test("header click cycles asc -> desc -> none and moves aria-sort to that column only", async ({ page }) => {
        const table = block(page, "detail");
        const headers = table.locator("thead th");
        const salesButton = headers.nth(1).getByRole("button");
        await salesButton.click();
        await expect(headers.nth(1)).toHaveAttribute("aria-sort", "ascending");
        await expect(table.locator('thead th[aria-sort="ascending"], thead th[aria-sort="descending"]')).toHaveCount(1);
        await expect(headers.nth(0)).toHaveAttribute("aria-sort", "none");
        await salesButton.click();
        await expect(headers.nth(1)).toHaveAttribute("aria-sort", "descending");
        await salesButton.click();
        await expect(headers.nth(1)).toHaveAttribute("aria-sort", "none");
        await expect(table.locator('thead th[aria-sort="none"]')).toHaveCount(4);
      });

      test("keyboard: Tab reaches the header buttons in order; Enter and Space sort", async ({ page }) => {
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

      test("header buttons are at least 44px tall; the scroll region is focusable", async ({ page }) => {
        const table = block(page, "detail");
        const heights = await table.locator("thead th button").evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
        for (const h of heights) expect(h).toBeGreaterThanOrEqual(44);
        await expect(table.locator("[data-distill-table-scroller]")).toHaveAttribute("tabindex", "0");
      });

      test("the page never overflows horizontally; the table has no inner vertical scroll", async ({ page }) => {
        expect(await pageOverflowX(page)).toBeLessThanOrEqual(0);
        const scroller = block(page, "detail").locator("[data-distill-table-scroller]");
        const { sh, ch, sw, cw } = await scroller.evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight, sw: el.scrollWidth, cw: el.clientWidth }));
        expect(sh).toBeLessThanOrEqual(ch + 1);
        // 4 columns of at least 120px do not fit in a 390px page: the table scrolls inside the block
        if (width === 390) expect(sw).toBeGreaterThan(cw);
      });

      test("screenshot", async ({ page }) => {
        mkdirSync(EVIDENCE, { recursive: true });
        await block(page, "detail").screenshot({ path: join(EVIDENCE, `table-inline-${mode}-${width}.png`) });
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

test("ref table: a skeleton is shown while the first page is loading, and the block has not settled", async ({ page }) => {
  await open(page, "clean/ref-table", { delay: 3000 }, 1280);
  const table = block(page, "orders-table");
  await expect(table.locator('[role="status"][aria-busy="true"]')).toBeVisible();
  await expect(table.locator("table")).toHaveCount(0);
  await expect(table.locator(`[${SETTLED}]`)).toHaveCount(0);
});

const REAL = "needs the real data layer (T1.4)";

// Both samples have an "orders-table" ref table: clean/ref-table and clean/monthly-report (report mode first).
const REF_SAMPLES = ["clean/ref-table", "clean/monthly-report"] as const;

for (const mode of MODES) {
  test.describe(`ref table, ${mode}, 1280px`, () => {
    for (const sample of REF_SAMPLES) {
    test.fixme(`rendered rows stay within visible + DOM_ROW_MARGIN (100k rows, ${sample}), last rows reachable, no errors — ${REAL}`, async ({ page }) => {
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
      await table.screenshot({ path: join(EVIDENCE, `table-ref-${sample.replace("clean/", "")}-${mode}-1280.png`) });
    });
    }

    test.fixme(`sort: a header click changes aria-sort and calls the resolver again — ${REAL}`, async ({ page }) => {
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
  test.fixme(`no inner vertical scroll: the page scrolls, rows stay within the bound, the table scrolls horizontally — ${REAL} + the real tier measurement (T1.2)`, async ({ page }) => {
    await open(page, "clean/ref-table", { mode: "dashboard", rows: 100_000 }, 390);
    const table = block(page, "orders-table");
    const scroller = table.locator("[data-distill-table-scroller]");
    await expect(table.locator("tbody tr[aria-rowindex]").first()).toBeVisible();
    const dims = await scroller.evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight, sw: el.scrollWidth, cw: el.clientWidth, oy: getComputedStyle(el).overflowY }));
    // no vertical scroll container: it grows with the 100k virtual rows and the page scrolls
    expect(dims.sh).toBeLessThanOrEqual(dims.ch + 1);
    expect(dims.sw).toBeGreaterThan(dims.cw); // 5 columns do not fit in 390px: horizontal scroll inside the block
    expect(await pageOverflowX(page)).toBeLessThanOrEqual(0);
    const viewportHeight = await page.evaluate(() => window.innerHeight); // the page scrolls: its viewport is the virtualiser's
    const bound = visibleRows(viewportHeight) + DOM_ROW_MARGIN;
    expect(await table.locator("tbody tr[aria-rowindex]").count()).toBeLessThanOrEqual(bound);
    // scroll the page to the end
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(table.locator('tbody tr[aria-rowindex="100001"]')).toHaveCount(1);
    expect(await table.locator("tbody tr[aria-rowindex]").count()).toBeLessThanOrEqual(bound);
    mkdirSync(EVIDENCE, { recursive: true });
    await page.screenshot({ path: join(EVIDENCE, "table-ref-narrow-390.png") });
  });
});

test.describe("ref table, print target", () => {
  test.fixme(`native table with a header and the 「他 N 件」 line (maxRows 200 of 100000) — ${REAL}`, async ({ page }) => {
    await open(page, "clean/ref-table", { mode: "report", target: "print", rows: 100_000 }, 1280);
    const table = block(page, "orders-table");
    await expect(table.locator("table > thead")).toHaveCount(1);
    await expect(table.locator("tbody tr")).toHaveCount(200);
    await expect(table.getByRole("button")).toHaveCount(0);
    await expect(table).toContainText("99800");
    await expect(table.locator(`[${SETTLED}]`)).toHaveAttribute(SETTLED, "success");
    expect((await probe(page)).ready).toBe(true);
    mkdirSync(EVIDENCE, { recursive: true });
    await table.screenshot({ path: join(EVIDENCE, "table-ref-print-1280.png") });
  });
});

test("monthly-report: the ref table renders in report mode without breaking the page", async ({ page }) => {
  await open(page, "clean/monthly-report", { mode: "report", delay: 3000 }, 1280);
  await expect(block(page, "orders-table")).toBeVisible();
  expect(await pageOverflowX(page)).toBeLessThanOrEqual(0);
});
