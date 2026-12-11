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
type Params = {
  filtersFromParams(
    filters: { id: string; type: string }[],
    params: Record<string, string | string[] | undefined>,
  ): Record<string, unknown>;
  writeFilterParams(params: URLSearchParams, ids: string[], filters: Record<string, unknown>): void;
};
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

/** Puts a mark on the renderer's root element; a renderer that mounts again has no mark. */
const markRoot = (page: Page) =>
  page.evaluate(() =>
    document.querySelector("[data-distill-root]")?.setAttribute("data-test-mark", "1"),
  );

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

  test("a client navigation to other filters applies them", async ({ page }) => {
    await openReady(page, "/filters?f.region=North");
    const ui = dashboard(page);
    await expect(ui.region).toContainText("1 selected");
    await expect(ui.orders).toContainText("North");
    await expect(ui.orders).not.toContainText("East");

    await markRoot(page);
    // What a <Link> or router.push does: the server renders the page again with the new parameters.
    await page.evaluate(() => {
      (window as unknown as { next: { router: { push(href: string): void } } }).next.router.push(
        "/filters?f.region=East",
      );
    });
    await expect(ui.orders).toContainText("East");
    await expect(ui.orders).not.toContainText("North");
    await expect(ui.region).toContainText("1 selected");
    // The renderer mounted again (the mark is gone).
    await expect(page.locator("[data-distill-root]")).not.toHaveAttribute("data-test-mark", "1");
  });

  test("a change the user makes keeps the renderer mounted and the focus in place", async ({
    page,
  }) => {
    await openReady(page, "/filters");
    const ui = dashboard(page);
    await markRoot(page);
    await ui.search.click();
    await ui.search.pressSequentially("Cust");
    // The URL follows (`writeUrl` ran), and still the same renderer, with the cursor in the box.
    await expect.poll(param(page, "f.q")).toEqual(["Cust"]);
    await expect(ui.search).toBeFocused();
    await expect(ui.search).toHaveValue("Cust");
    await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-test-mark", "1");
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

  test("a parameter that is not a filter of the document survives a change", async ({ page }) => {
    await openReady(page, "/filters?f.tab=2&f.region=North");
    const ui = dashboard(page);
    await ui.channel.selectOption("Online");
    await expect.poll(param(page, "f.channel")).toEqual(["Online"]);
    expect(param(page, "f.tab")()).toEqual(["2"]);
    expect(param(page, "f.region")()).toEqual(["North"]);
  });
});

// The helpers and the resolver of the example, without a browser.
test.describe("example-next filter parameters and resolver", () => {
  const ids = ["region", "year"];
  let filtersFromParams: Params["filtersFromParams"];
  let writeFilterParams: Params["writeFilterParams"];
  let orders: Orders["orders"];
  test.beforeAll(async () => {
    ({ filtersFromParams, writeFilterParams } = await loadFilters<Params>("filter-params.ts"));
    ({ orders } = await loadFilters<Orders>("orders.ts"));
  });

  test("writeFilterParams replaces the parameters of the given filters only", () => {
    const params = new URLSearchParams(
      "f.tab=2&ref=mail&f.region=North&f.region=South&f.year=2025",
    );
    writeFilterParams(params, ids, { region: ["East"], year: "" });
    expect(params.getAll("f.region")).toEqual(["East"]);
    expect(params.getAll("f.year")).toEqual([""]);
    expect(params.getAll("f.tab")).toEqual(["2"]);
    expect(params.getAll("ref")).toEqual(["mail"]);
  });

  test("filtersFromParams reads only the filters of the document", () => {
    const filters = [
      { id: "region", type: "multi_select" },
      { id: "year", type: "select" },
    ];
    expect(filtersFromParams(filters, { "f.region": ["North", "East"], "f.tab": "2" })).toEqual({
      region: ["North", "East"],
    });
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
