// Filters in print (ADR 0002 D-5, D-4): report mode and the three print paths show the applied-filter summary where
// the screen has the filter bar, over the same filtered data.
// The sample is still `pending` in the manifest, so it is served with page.route.
//  - `target="print"`, Ctrl+P and report mode run on e2e.html (`docUrl`, controlled state).
//  - Button print needs a host print button, which only e2e-print.html has, with a built-in document. The spec swaps
//    that document for the sample at the network level and records the queries of the page's resolver.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { parsePdf } from "../fixtures/pdf.ts";
import { SAMPLES_DIR } from "../fixtures/samples.ts";

const DOC_URL = "/__e2e__/filters-dashboard.json";
const ROOT = "[data-distill-root]";
const READY = `${ROOT}[data-distill-ready="true"]`;
const COPY = "[data-distill-print-copy]";
const SUMMARY = "[data-distill-filter-summary]";
const PDF_OPTIONS = { format: "A4", preferCSSPageSize: true, printBackground: true } as const;
/** The first words of the sample's first block: the summary has to come before them. */
const FIRST_BLOCK = "Use the filters to narrow";

test.use({ viewport: { width: 1280, height: 900 }, locale: "en-US" });

interface Query {
  purpose: string;
  filters: unknown;
}
interface Snapshot {
  text: string;
  bars: number;
  salesRows: string[];
}
interface E2eWindow {
  __distill: { resolverQueries: Query[] };
  __distillParent: { setState(state: unknown): void };
  __filterQueries?: Query[];
  __printCalls: number;
  __snapshot?: Snapshot;
}

const sample = () => readFileSync(join(SAMPLES_DIR, "clean/filters-dashboard.json"), "utf8");

// A choice with a small, known result: two of the 24 inline rows.
const CHOSEN = { region: ["North", "South"], channel: "Retail", year: "2026", status: ["paid"] };
const CHOSEN_SUMMARY =
  "Filters applied Region: North, South, Channel: Retail, Year: 2026, Status: paid";
const CHOSEN_DAYS = ["Feb 15, 2026", "May 15, 2026"];
/** What the `orders` resolver gets for CHOSEN: only the filters bound to that dataset, grouped by filter. */
const CHOSEN_ORDERS_FILTERS = [
  {
    id: "region",
    type: "multi_select",
    conditions: [{ field: "region", op: "in", value: ["North", "South"] }],
  },
  {
    id: "status",
    type: "multi_select",
    conditions: [{ field: "status", op: "in", value: ["paid"] }],
  },
];
const DEFAULT_SUMMARY = "Filters applied Year: 2026, Period: From Apr 1, 2025";

async function open(page: Page, params: Record<string, string> = {}): Promise<void> {
  await page.route(`**${DOC_URL}`, (route) =>
    route.fulfill({ contentType: "application/json", body: sample() }),
  );
  const search = new URLSearchParams({
    scenario: "controlled",
    docUrl: DOC_URL,
    width: "1280",
    ...params,
  });
  await page.goto(`/e2e.html?${search}`);
  await expect(page.locator(READY)).toBeVisible();
}

const parentSets = (page: Page, filters: Record<string, unknown>) =>
  page.evaluate((f) => {
    (window as unknown as E2eWindow).__distillParent.setState({
      switch: {},
      sort: {},
      filters: f,
    });
  }, filters);

const queries = (page: Page, purpose: string) =>
  page.evaluate(
    (p) =>
      (window as unknown as E2eWindow).__distill.resolverQueries.filter((q) => q.purpose === p),
    purpose,
  );

const bar = (page: Page) => page.getByRole("group", { name: "Filters", exact: true });

/** The text of the first column of the sales table inside `scope`. */
const salesDays = (page: Page, scope: string) =>
  page.locator(`${scope} [data-distill-block="sales-table"] tbody tr td:first-child`);

const squash = (s: string) => s.replace(/\s+/g, "");
const pdfText = async (page: Page) =>
  squash(
    parsePdf(await page.pdf(PDF_OPTIONS))
      .map((p) => p.text)
      .join(""),
  );

function expectSummaryBeforeContent(text: string, summary: string): void {
  const at = text.indexOf(squash(summary));
  expect(at, "the summary is not in the PDF").toBeGreaterThan(-1);
  const content = text.indexOf(squash(FIRST_BLOCK));
  expect(content, "the first block is not in the PDF").toBeGreaterThan(-1);
  expect(at).toBeLessThan(content);
  // A control of the filter bar.
  expect(text).not.toContain(squash("Clear all"));
}

test.describe("report mode on screen", () => {
  test("shows the summary instead of the bar and follows the controlled filters", async ({
    page,
  }) => {
    await open(page, { mode: "report" });
    const summary = page.locator(SUMMARY);
    await expect(summary).toHaveText(DEFAULT_SUMMARY);
    await expect(summary).toBeVisible();
    await expect(bar(page)).toHaveCount(0);

    await parentSets(page, CHOSEN);
    await expect(summary).toHaveText(CHOSEN_SUMMARY);
    await expect(salesDays(page, ROOT)).toHaveText(CHOSEN_DAYS);

    await parentSets(page, {});
    await expect(summary).toHaveCount(0);
    await expect(bar(page)).toHaveCount(0);
  });

  test("a long unbroken search string wraps inside a narrow page", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await open(page, { mode: "report", width: "390" });
    const long = "x".repeat(200);
    await parentSets(page, { q: long });
    const summary = page.locator(SUMMARY);
    await expect(summary).toContainText(long);
    const box = await summary.evaluate((el) => ({
      overflow: el.scrollWidth - el.clientWidth,
      past:
        el.getBoundingClientRect().right -
        (el.closest("[data-distill-root]") as HTMLElement).getBoundingClientRect().right,
      lines: el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight),
    }));
    expect(box.overflow).toBeLessThanOrEqual(0);
    expect(box.past).toBeLessThanOrEqual(0.5);
    expect(box.lines).toBeGreaterThan(2);
  });

  test("dashboard mode on screen has the bar and no summary", async ({ page }) => {
    await open(page);
    await expect(bar(page)).toBeVisible();
    await expect(page.locator(SUMMARY)).toHaveCount(0);
  });
});

test('target="print": summary first, filtered rows, and the print query carries the filters', async ({
  page,
}) => {
  await open(page, { target: "print" });
  await expect(page.locator(SUMMARY)).toHaveText(DEFAULT_SUMMARY);

  await parentSets(page, CHOSEN);
  await expect(page.locator(SUMMARY)).toHaveText(CHOSEN_SUMMARY);
  await expect
    .poll(async () => (await queries(page, "print")).at(-1)?.filters)
    .toEqual(CHOSEN_ORDERS_FILTERS);
  await expect(page.locator(READY)).toBeVisible();

  await expect(salesDays(page, ROOT)).toHaveText(CHOSEN_DAYS);
  await expect(bar(page)).toHaveCount(0);
  expect((await page.locator(ROOT).innerText()).trimStart()).toMatch(/^Filters applied/);
  expectSummaryBeforeContent(await pdfText(page), CHOSEN_SUMMARY);
});

/** Appended to the print fixture module: records what its resolver is asked, filters included. */
const RECORD_QUERIES = `
const __makeResolver = remoteResolver;
remoteResolver = () => {
  const resolve = __makeResolver();
  return (query) => {
    (window.__filterQueries ??= []).push({ purpose: query.purpose, filters: query.filters });
    return resolve(query);
  };
};
`;

test("button print: summary first, filtered rows, and the print query carries the screen's filters", async ({
  page,
}) => {
  const doc = JSON.parse(sample());
  // The fixture page has one resolver, named "remote".
  doc.datasets.orders.sourceKey = "remote";
  await page.route(/\/e2e-print\/button-print\.json/, (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `export default ${JSON.stringify(doc)};`,
    }),
  );
  await page.route(/\/e2e-print\/pages\.tsx/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: `${await response.text()}\n${RECORD_QUERIES}` });
  });
  await page.addInitScript(() => {
    const w = window as unknown as E2eWindow;
    w.__printCalls = 0;
    window.print = () => {
      w.__printCalls++;
    };
  });
  await page.goto("/e2e-print.html?fixture=button-print");
  await expect(page.locator(READY)).toBeVisible();

  // Chosen on screen, in the bar, on top of the sample's defaults (year and period).
  await bar(page).getByRole("combobox", { name: "Channel" }).selectOption("Retail");
  await bar(page).getByRole("searchbox", { name: "Search" }).fill("Premium");
  const screenFilters = async () =>
    page.evaluate(
      () =>
        (window as unknown as E2eWindow).__filterQueries
          ?.filter((q) => q.purpose === "screen")
          .at(-1)?.filters as { id: string }[] | undefined,
    );
  await expect.poll(async () => (await screenFilters())?.map((f) => f.id)).toEqual(["period", "q"]);
  const onScreen = await screenFilters();
  const days = ["Feb 15, 2026", "Aug 15, 2026"];
  await expect(salesDays(page, ROOT)).toHaveText(days);

  await page.locator("#print-button").click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as E2eWindow).__printCalls))
    .toBe(1);

  const summary =
    "Filters applied Channel: Retail, Year: 2026, Period: From Apr 1, 2025, Search: contains “Premium”";
  const copy = page.locator(COPY);
  await expect(copy.locator(SUMMARY)).toHaveText(summary);
  expect((await copy.textContent())?.trimStart()).toMatch(/^Filters applied/);
  await expect(copy.locator("fieldset")).toHaveCount(0);
  await expect(salesDays(page, COPY)).toHaveText(days);
  const printQueries = await page.evaluate(() =>
    (window as unknown as E2eWindow).__filterQueries?.filter((q) => q.purpose === "print"),
  );
  expect(printQueries?.length).toBeGreaterThan(0);
  for (const query of printQueries ?? []) expect(query.filters).toEqual(onScreen);

  expectSummaryBeforeContent(await pdfText(page), summary);
});

test("Ctrl+P: the snapshot starts with the summary and shows the filtered loaded rows", async ({
  page,
}) => {
  await open(page);
  await parentSets(page, CHOSEN);
  await expect
    .poll(async () => (await queries(page, "screen")).at(-1)?.filters)
    .toEqual(CHOSEN_ORDERS_FILTERS);
  await expect(page.locator(READY)).toBeVisible();
  await expect(salesDays(page, ROOT)).toHaveText(CHOSEN_DAYS);

  // Added after the renderer's own listener, so it sees the tree as it is printed.
  await page.evaluate(() => {
    window.addEventListener("beforeprint", () => {
      const root = document.querySelector<HTMLElement>("[data-distill-root]")!;
      (window as unknown as E2eWindow).__snapshot = {
        text: root.textContent ?? "",
        bars: root.querySelectorAll('fieldset[aria-label="Filters"]').length,
        salesRows: Array.from(
          root.querySelectorAll('[data-distill-block="sales-table"] tbody tr td:first-child'),
          (cell) => cell.textContent ?? "",
        ),
      };
    });
  });
  const printed = await pdfText(page);
  const snapshot = await page.evaluate(() => (window as unknown as E2eWindow).__snapshot);

  expect(snapshot?.text.trimStart()).toMatch(/^Filters applied/);
  expect(snapshot?.bars).toBe(0);
  expect(snapshot?.salesRows).toEqual(CHOSEN_DAYS);
  expectSummaryBeforeContent(printed, CHOSEN_SUMMARY);
  // The snapshot is made from the rows already loaded: nothing is asked again.
  expect(await queries(page, "print")).toEqual([]);
  expect(await queries(page, "snapshot")).toEqual([]);

  // Back on screen as it was.
  await expect(bar(page)).toBeVisible();
  await expect(page.locator(SUMMARY)).toHaveCount(0);
});
