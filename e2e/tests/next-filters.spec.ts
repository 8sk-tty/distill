// example-next: the filters of /filters live in the URL, and /print has a cover and page numbers.
// Needs the opt-in Next server: E2E_NEXT=1 (see playwright.config.ts).
import { expect, test, type Page } from "@playwright/test";
import { join } from "node:path";
import { parsePdf } from "../fixtures/pdf.ts";
import { nextPort } from "../playwright.config.ts";

const base = `http://localhost:${nextPort}`;

// The example's own helpers, loaded by path at run time. A static import would make this tsconfig
// type-check the library sources they pull in, and it has no `jsx` setting for them.
const FILTERS_DIR = join(import.meta.dirname, "../../apps/example-next/src/app/filters");
const loadFilters = <T>(file: string): Promise<T> => import(join(FILTERS_DIR, file));
type Orders = {
  orders(query: object): Promise<{ rows: Record<string, unknown>[]; total: number }>;
};

test.skip(!process.env.E2E_NEXT, "set E2E_NEXT=1 to run against apps/example-next");
// The first request compiles the route (next dev), so allow a generous timeout.
test.setTimeout(180_000);

async function openReady(page: Page, path: string) {
  await page.goto(`${base}${path}`, { waitUntil: "domcontentloaded" });
  const root = page.locator("[data-distill-root]");
  await expect(root).toHaveAttribute("data-distill-ready", "true", { timeout: 120_000 });
  await expect(root).toHaveAttribute("data-distill-errors", "0");
}

/** The controls of samples/clean/filters-dashboard.json, and its two tables. */
function dashboard(page: Page) {
  const bar = page.getByRole("group", { name: "Filters", exact: true });
  const period = bar.getByRole("group", { name: "Period" });
  return {
    region: bar.getByRole("button", { name: /^Region/ }),
    channel: bar.getByRole("combobox", { name: "Channel" }),
    year: bar.getByRole("combobox", { name: "Year" }),
    from: period.getByLabel("From"),
    to: period.getByLabel("To"),
    search: bar.getByRole("searchbox", { name: "Search" }),
    sales: page.locator('[data-distill-block="sales-table"]'),
    orders: page.locator('[data-distill-block="orders-table"]'),
  };
}

/** The values of one query parameter of the address bar. */
const param = (page: Page, name: string) => () => new URL(page.url()).searchParams.getAll(name);

test.describe("example-next /filters", () => {
  test.use({ viewport: { width: 1280, height: 900 }, locale: "en-US" });

  test("a URL with filter parameters opens with those filters applied", async ({ page }) => {
    await openReady(
      page,
      "/filters?f.region=North&f.region=South&f.channel=Partner&f.year=2025&f.period=2025-06-01..2025-12-31",
    );
    const ui = dashboard(page);
    await expect(ui.region).toContainText("2 selected");
    await expect(ui.channel).toHaveValue("Partner");
    await expect(ui.year).toHaveValue("2025");
    await expect(ui.from).toHaveValue("2025-06-01");
    await expect(ui.to).toHaveValue("2025-12-31");

    // Inline rows: June (South) and September (North) are the only ones that pass.
    await expect(ui.sales).toContainText("$29,595");
    await expect(ui.sales).toContainText("$23,352");
    await expect(ui.sales).not.toContainText("$31,271");
    await expect(ui.sales).not.toContainText("$25,028");
    // Ref rows: the resolver got the region filter too.
    await expect(ui.orders).toContainText("North");
    await expect(ui.orders).toContainText("South");
    await expect(ui.orders).not.toContainText("East");
    await expect(ui.orders).not.toContainText("West");
  });

  test("changing a filter updates the URL, and a reload keeps it", async ({ page }) => {
    await openReady(page, "/filters?ref=mail");
    const ui = dashboard(page);
    // The document's defaults.
    await expect(ui.year).toHaveValue("2026");
    await expect(ui.from).toHaveValue("2025-04-01");

    await ui.channel.selectOption("Online");
    await expect.poll(param(page, "f.channel")).toEqual(["Online"]);

    await ui.region.click();
    await page.getByRole("checkbox", { name: "North", exact: true }).click();
    await page.getByRole("checkbox", { name: "East", exact: true }).click();
    await page.keyboard.press("Escape");
    await expect.poll(param(page, "f.region")).toEqual(["North", "East"]);

    // A cleared filter stays in the URL, empty: otherwise a reload would bring its default back.
    await ui.year.selectOption("");
    await expect.poll(param(page, "f.year")).toEqual([""]);
    await ui.search.fill("Customer 1");
    await expect.poll(param(page, "f.q")).toEqual(["Customer 1"]);
    // Parameters that are not filters are left alone.
    expect(param(page, "ref")()).toEqual(["mail"]);

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator("[data-distill-root]")).toHaveAttribute(
      "data-distill-ready",
      "true",
      {
        timeout: 120_000,
      },
    );
    await expect(ui.channel).toHaveValue("Online");
    await expect(ui.region).toContainText("2 selected");
    await expect(ui.year).toHaveValue("");
    await expect(ui.from).toHaveValue("2025-04-01");
    await expect(ui.search).toHaveValue("Customer 1");
  });

  test("sorting a column of the ref table sorts the rows the resolver returns", async ({
    page,
  }) => {
    await openReady(page, "/filters");
    const ui = dashboard(page);
    const firstRow = () => ui.orders.getByRole("row").nth(1);
    // The document's default sort is newest first.
    await expect(firstRow()).toContainText("Customer 240");

    // The accessible name of the header button is "Sort by Customer"; find it by its column.
    await ui.orders.locator("th", { hasText: "Customer" }).getByRole("button").click();
    await expect(firstRow()).toContainText("Customer 1");
    await expect(firstRow()).not.toContainText("Customer 240");
  });
});

// The helpers and the resolver of the example, without a browser.
test.describe("example-next filter parameters and resolver", () => {
  let orders: Orders["orders"];
  test.beforeAll(async () => {
    ({ orders } = await loadFilters<Orders>("orders.ts"));
  });

  const query = (extra: object = {}) => ({
    sourceKey: "orders",
    page: 0,
    pageSize: 5,
    purpose: "screen" as const,
    signal: new AbortController().signal,
    ...extra,
  });

  test("the resolver sorts by an allowed column, and ignores an unknown one", async () => {
    const byAmount = await orders(query({ sort: [{ field: "amount", dir: "desc" }] }));
    const amounts = byAmount.rows.map((row) => Number(row.amount));
    expect(amounts).toEqual([...amounts].sort((a, b) => b - a));
    expect(byAmount.total).toBe(240);

    const unsorted = await orders(query());
    for (const field of ["nope", "__proto__", "toString"]) {
      expect(await orders(query({ sort: [{ field, dir: "asc" }] }))).toEqual(unsorted);
    }
  });

  test("the resolver refuses a purpose it does not know", async () => {
    for (const purpose of ["screen", "print", "export"]) {
      await expect(orders(query({ purpose }))).resolves.toMatchObject({ total: 240 });
    }
    await expect(orders(query({ purpose: "audit" }))).rejects.toThrow();
  });
});

test.describe("example-next /print", () => {
  test.use({ viewport: { width: 1000, height: 1200 } });

  test("the PDF has a cover, and page numbers on every page after it", async ({ page }) => {
    await openReady(page, "/print");
    const pages = parsePdf(
      await page.pdf({ format: "A4", preferCSSPageSize: true, printBackground: true }),
    );
    expect(pages.length).toBeGreaterThan(1);

    // The cover is a page of its own: the report's title, none of its blocks, no page number.
    expect(pages[0]?.text).toContain("月次ビジネスレポート");
    expect(pages[0]?.text).not.toContain("MRR 推移");
    expect(pages.map((p) => p.text.match(/\d+ \/ \d+/g) ?? [])).toEqual(
      pages.map((_, i) => (i === 0 ? [] : [`${i + 1} / ${pages.length}`])),
    );
  });
});
