// The `repeat` block (design v1/m6.md 3.2 and 6) in a real browser: columns per width and in print, filters,
// drawing replicas as they come into view, print before any scroll, cross-filter and axe.
// Documents: e2e/fixtures/repeat.ts, served to /e2e.html through `docUrl`.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { parsePdf } from "../fixtures/pdf.ts";
import {
  AREAS,
  EMPTY_IN_JANUARY,
  inlineRepeat,
  PLANS,
  refRepeat,
  switchRepeat,
  tablesRepeat,
  tallRepeat,
} from "../fixtures/repeat.ts";

const DOC_PATH = "/__repeat.json";

/** What these tests read of the probe of /e2e.html. */
interface Probe {
  events: { kind: string; diagnostics?: unknown[] }[];
  resolverQueries: { purpose?: string; filters?: unknown }[];
}

// still charts, so that a click lands on a bar
test.use({ reducedMotion: "reduce" });

async function open(page: Page, document: unknown, query: Record<string, string> = {}) {
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: document }));
  await page.goto(`/e2e.html?${new URLSearchParams({ docUrl: DOC_PATH, ...query })}`);
  await ready(page);
}

const ready = (page: Page) =>
  expect(page.locator("[data-distill-ready]").first()).toHaveAttribute(
    "data-distill-ready",
    "true",
    { timeout: 15_000 },
  );

const repeat = (page: Page, name: string) => page.getByRole("group", { name });
const cells = (page: Page) => page.locator("[data-ds-replica]");
const drawn = (page: Page) => page.locator("[data-ds-replica] [data-distill-block]");
const charts = (page: Page) =>
  page.locator("[data-ds-replica] svg.recharts-surface:has(.recharts-bar-rectangle)");

/** Scrolls every replica into view, one after the other. */
async function seeAll(page: Page) {
  const count = await cells(page).count();
  for (let i = 0; i < count; i++) await cells(page).nth(i).scrollIntoViewIfNeeded();
  await expect(drawn(page)).toHaveCount(count);
  await ready(page);
}

/** The number of distinct left edges of the replicas. */
const columns = (page: Page) =>
  cells(page).evaluateAll(
    (all) => new Set(all.map((el) => Math.round(el.getBoundingClientRect().left))).size,
  );

const events = (page: Page) =>
  page.evaluate(() => (window as unknown as { __distill: Probe }).__distill.events);
const codes = async (page: Page) =>
  (await events(page)).flatMap((e) =>
    ((e.diagnostics ?? []) as { code: string }[]).map((d) => d.code),
  );

test("twelve charts in three columns, some empty by the filter, and the rest counted", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  await open(page, inlineRepeat);
  await expect(cells(page)).toHaveCount(12);
  // only what has come into view is drawn, and the page is ready without the others
  expect(await drawn(page).count()).toBeLessThan(12);
  expect(await columns(page)).toBe(3);
  await seeAll(page);
  await expect(repeat(page, "Sales by region")).toBeVisible();
  await expect(page.getByRole("heading", { level: 3, name: "Sales by region" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 4, name: "R01" })).toBeVisible();
  await expect(charts(page)).toHaveCount(12 - EMPTY_IN_JANUARY.length);
  await expect(cells(page).filter({ hasText: /データがありません|No data/ })).toHaveCount(3);
  await expect(repeat(page, "Sales by region").getByText(/^(他 2 件|2 more rows)$/)).toHaveCount(1);
  expect((await charts(page).first().boundingBox())!.height).toBe(200);
  expect((await codes(page)).filter((code) => code === "repeat_truncated")).toHaveLength(1);
});

test("one column at 375 px", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await open(page, inlineRepeat);
  await seeAll(page);
  expect(await columns(page)).toBe(1);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("a filter changed while some replicas are not drawn yet reaches them when they come", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  await open(page, inlineRepeat);
  expect(await drawn(page).count()).toBeLessThan(12);
  await page.getByRole("combobox", { name: "Month" }).first().selectOption("Feb");
  await ready(page);
  await seeAll(page);
  // February has rows for every region
  await expect(charts(page)).toHaveCount(12);
});

for (const mode of ["dashboard", "report"] as const) {
  test(`${mode}: print before any scroll draws every replica, in three columns`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 400 });
    await open(page, inlineRepeat, { mode });
    expect(await drawn(page).count()).toBeLessThan(12);
    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    await page.emulateMedia({ media: "print" });
    await expect(drawn(page)).toHaveCount(12);
    await expect(charts(page)).toHaveCount(12 - EMPTY_IN_JANUARY.length);
    expect(await columns(page)).toBe(3);
    // a replica is not cut by a page break
    await expect(page.locator('[data-ds-replica][data-ds-break="avoid"]')).toHaveCount(12);
  });
}

test("a bar picked in one replica filters the table, and no replica of the same repeat", async ({
  page,
}) => {
  await open(page, inlineRepeat);
  await seeAll(page);
  const marks = page.locator("[data-ds-replica] [data-distill-mark]");
  const before = await marks.count();
  await cells(page).first().locator("[data-distill-mark]").first().click();
  await expect(page.locator('[data-distill-block="all"] tbody tr')).toHaveCount(2);
  await expect(marks).toHaveCount(before);
  await expect(charts(page)).toHaveCount(9);
  // the other replicas are only marked
  await expect(cells(page).nth(1).locator("[data-distill-mark]").first()).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(cells(page).first().locator("[data-distill-mark]").first()).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("a ref replica asks for its rows only once it is on screen; Ctrl+P draws the rest too", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 400 });
  await open(page, refRepeat, { rows: "8" });
  const asked = () =>
    page.evaluate(() =>
      (window as unknown as { __distill: Probe }).__distill.resolverQueries.map(
        (q) => (q.filters as { conditions: { value: string }[] }[]).at(-1)!.conditions[0]!.value,
      ),
    );
  const first = await asked();
  expect(first.length).toBeGreaterThan(0);
  expect(first).not.toContain(PLANS.at(-1));
  await cells(page).last().scrollIntoViewIfNeeded();
  await expect.poll(asked).toContain(PLANS.at(-1));
  await ready(page);
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  // Ctrl+P cannot wait for a resolver: a replica never seen is drawn, and says its rows are not loaded
  await expect(drawn(page)).toHaveCount(PLANS.length);
  expect(new Set(await asked()).size).toBeLessThan(PLANS.length);
  await expect(cells(page).nth(3)).toContainText(/print button|印刷ボタン/);
});

test("target=print asks for every ref replica with purpose print", async ({ page }) => {
  // The tree the print button prints: nothing is scrolled, everything is asked for
  await open(page, refRepeat, { rows: "8", target: "print" });
  await expect(drawn(page)).toHaveCount(PLANS.length);
  const purposes = await page.evaluate(() =>
    (window as unknown as { __distill: Probe }).__distill.resolverQueries.map((q) => q.purpose),
  );
  expect(purposes).toEqual(PLANS.map(() => "print"));
});

for (const [name, document] of [
  ["inline", inlineRepeat],
  ["ref", refRepeat],
] as const) {
  test(`no accessibility violations: ${name}`, async ({ page }) => {
    await open(page, document, { rows: "8" });
    await seeAll(page);
    const result = await new AxeBuilder({ page }).include("[data-distill-root]").analyze();
    // serious and worse: the table block's scroll region repeats its card's name (`landmark-unique`, moderate)
    const serious = result.violations.filter(
      (v) => v.impact === "serious" || v.impact === "critical",
    );
    expect(serious).toEqual([]);
  });
}

// The pending block of a url repeat goes away when the rows arrive. Page: apps/playground/src/e2e/chart-url.tsx.
for (const [name, moved] of [
  ["focus left in the pending block goes to the repeat", false],
  ["focus moved elsewhere during a retry stays there", true],
] as const) {
  test(`url repeat: ${name}`, async ({ page }) => {
    const waiting: (() => void)[] = [];
    const statuses = [500, 200];
    await page.route("https://data.example.test/api/**", async (route) => {
      const status = statuses.shift() ?? 200;
      await new Promise<void>((resolve) => waiting.push(resolve));
      await route.fulfill({
        status,
        headers: { "access-control-allow-origin": "*" },
        json: { rows: [{ region: "East", sales: 1 }] },
      });
    });
    const release = async () => {
      await expect.poll(() => waiting.length).toBeGreaterThan(0);
      waiting.shift()!();
    };
    await page.goto("/chart-url.html?repeat=1");
    await release();
    const retry = page.getByRole("button", { name: "Retry" });
    await retry.focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => waiting.length).toBe(1);
    const elsewhere = page.getByRole("button", { name: "Elsewhere" });
    if (moved) {
      await page.evaluate(() => {
        const button = document.createElement("button");
        button.textContent = "Elsewhere";
        document.body.append(button);
        button.focus();
      });
    }
    await release();
    await expect(cells(page)).toHaveCount(1);
    await ready(page);
    await expect(moved ? elsewhere : repeat(page, "Sales per region")).toBeFocused();
  });
}

test("a repeat title is never the last thing of a page, in the PDF and in the page preview", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1000, height: 1200 });
  const pdfPages: number[] = [];
  // Each filler length puts the title about 68px further down: it passes through the end of the first page.
  for (let lines = 14; lines <= 26; lines += 2) {
    const document = tallRepeat(lines);
    await open(page, document, { mode: "report", target: "print" });
    const pages = parsePdf(
      await page.pdf({ format: "A4", preferCSSPageSize: true, printBackground: true }),
    ).map((p) => p.lines.map((l) => l.text).join("\n"));
    const title = pages.findIndex((text) => text.includes("Repeatedtitle"));
    const row = pages.findIndex((text) => text.includes("Alphaville"));
    expect({ lines, title }).toEqual({ lines, title: row });
    pdfPages.push(title);

    await page.unrouteAll();
    await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: document }));
    await page.goto(`/e2e.html?docUrl=${DOC_PATH}&mode=report&pagePreview=1`);
    await page.waitForFunction(
      () => (window as unknown as { __distill?: { ready: boolean } }).__distill?.ready === true,
    );
    await expect(page.locator("[data-distill-preview-paper]").first()).toBeVisible();
    const sheetOf = (text: string) =>
      page.evaluate((wanted) => {
        const sheets = [...window.document.querySelectorAll("[data-distill-preview-paper]")];
        const heading = [
          ...window.document.querySelectorAll("[data-distill-preview-content] :is(h3, h4)"),
        ].find((h) => h.textContent === wanted && h.getBoundingClientRect().height > 0)!;
        const { top } = heading.getBoundingClientRect();
        return sheets.filter((s) => s.getBoundingClientRect().top <= top).length - 1;
      }, text);
    await expect
      .poll(async () => ({
        lines,
        sheets: [await sheetOf("Repeatedtitle"), await sheetOf("Alphaville")],
      }))
      .toEqual({ lines, sheets: [title, title] });
  }
  // the sweep did cross the page end
  expect(new Set(pdfPages).size).toBeGreaterThan(1);
});

/** The replica the focus is in, or 0. Waits for the frames in which the observers answer. */
const focusedReplica = (page: Page) =>
  page.evaluate(async () => {
    for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(() => r(null)));
    await new Promise((r) => setTimeout(r, 50));
    const cell = document.activeElement?.closest("[data-ds-replica]");
    return Number(cell?.getAttribute("data-ds-replica") ?? 0);
  });

/** Presses `key` until the focus leaves the repeat; the replicas it went through, in order. */
async function walk(page: Page, key: "Tab" | "Shift+Tab") {
  const through: number[] = [];
  for (let presses = 0; presses < 200; presses++) {
    await page.keyboard.press(key);
    const n = await focusedReplica(page);
    if (n === 0 && through.length > 0) break;
    if (n !== 0 && n !== through.at(-1)) through.push(n);
  }
  return through;
}

const ALL = AREAS.map((_, i) => i + 1);

test("24 tables: every heading is there at load, and not every table", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  await open(page, tablesRepeat);
  const group = repeat(page, "Sales by area");
  for (const area of AREAS) {
    await expect(group.getByRole("heading", { name: area, exact: true })).toHaveCount(1);
  }
  expect(await drawn(page).count()).toBeGreaterThan(0);
  expect(await drawn(page).count()).toBeLessThan(AREAS.length);
});

test("24 tables: Tab reaches every replica in order", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  await open(page, tablesRepeat);
  expect(await walk(page, "Tab")).toEqual(ALL);
});

test("24 tables: Shift+Tab from below reaches every replica backwards", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  await open(page, tablesRepeat);
  await page.locator('[data-distill-block="below"] button').first().focus();
  // `walk` waits after each press only: the replicas by the button are drawn once it is in view
  await expect(
    page.locator(`[data-ds-replica="${AREAS.length}"] [data-distill-block]`),
  ).toHaveCount(1);
  expect(await walk(page, "Shift+Tab")).toEqual([...ALL].reverse());
});

const pdfText = async (page: Page) =>
  parsePdf(await page.pdf({ format: "A4", preferCSSPageSize: true, printBackground: true })).map(
    (p) => p.lines.map((l) => l.text).join("\n"),
  );

test("a titled repeat in a switch printed whole has its title once in the PDF", async ({
  page,
}) => {
  await open(page, switchRepeat(), { mode: "report", target: "print" });
  const text = (await pdfText(page)).join("\n");
  expect(text.split("Repeatedtitle").length - 1).toBe(1);
});

test("the description goes with the title and the first row in the PDF", async ({ page }) => {
  test.setTimeout(120_000);
  const pdfPages: number[] = [];
  for (let lines = 14; lines <= 26; lines += 2) {
    await open(page, tallRepeat(lines, "Describedhere"), { mode: "report", target: "print" });
    const pages = await pdfText(page);
    const pageOf = (wanted: string) => pages.findIndex((text) => text.includes(wanted));
    const title = pageOf("Repeatedtitle");
    expect({ lines, at: [pageOf("Describedhere"), pageOf("Alphaville")] }).toEqual({
      lines,
      at: [title, title],
    });
    pdfPages.push(title);
    await page.unrouteAll();
  }
  expect(new Set(pdfPages).size).toBeGreaterThan(1);
});

/** The replicas the fake adapter of chart-adapter-fixture.tsx drew, by the `blockId` it was given. */
const adapterDrew = (page: Page) =>
  page.evaluate(() => [
    ...new Set(
      (
        window as unknown as { __fakeAdapter?: { renders: { blockId: string }[] } }
      ).__fakeAdapter?.renders.map((r) => r.blockId),
    ),
  ]);
const WITH_ROWS = 12 - EMPTY_IN_JANUARY.length;

test("a host adapter draws every replica of a chart template on screen", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  await open(page, inlineRepeat, { fakeAdapter: "svg" });
  await seeAll(page);
  await expect(cells(page).locator('svg[data-fake-adapter][data-target="screen"]')).toHaveCount(
    WITH_ROWS,
  );
  await expect(page.locator(".recharts-surface")).toHaveCount(0);
  // adapters build ids from `blockId`: one per replica
  expect(await adapterDrew(page)).toHaveLength(WITH_ROWS);
});

test("a host adapter draws every replica of a chart template in print", async ({ page }) => {
  await open(page, inlineRepeat, { fakeAdapter: "svg", mode: "report", target: "print" });
  await expect(cells(page).locator('svg[data-fake-adapter][data-target="print"]')).toHaveCount(
    WITH_ROWS,
  );
  expect(await adapterDrew(page)).toHaveLength(WITH_ROWS);
  const text = (await pdfText(page)).join("\n");
  // the fake adapter writes the categories of each replica into its SVG
  expect(text.split("Pen").length - 1).toBeGreaterThanOrEqual(WITH_ROWS);
});
