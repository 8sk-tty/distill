// Tables together with CSV export and filters (ADR 0002 D-5, D-6), in the browser: the file of a ref
// dataset, an export under an active filter, the total row while filtered, and a KPI block that names a
// dataset. The samples are changed here, so none of this needs a sample of its own.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { download } from "../fixtures/download.ts";
import { SAMPLES_DIR } from "../fixtures/samples.ts";

const DOC_PATH = "/table-filters-doc.json";

test.use({ viewport: { width: 1280, height: 900 }, locale: "en-US" });

type Row = Record<string, string | number>;
interface Block {
  id: string;
  type: string;
  title?: string;
  dataset?: string;
  props?: Record<string, unknown>;
  children?: Block[];
}
interface Doc {
  datasets: Record<string, { columns: { key: string; label?: string }[]; rows?: Row[] }>;
  filters?: { id: string; defaultValue?: unknown }[];
  root: Block & { children: Block[] };
}
interface E2eWindow {
  __distill: {
    resolverCalls: { sourceKey: string; page: number }[];
    resolverQueries: { purpose: string; sort: unknown; filters: unknown }[];
  };
}

const readSample = (name: string) =>
  JSON.parse(readFileSync(join(SAMPLES_DIR, `${name}.json`), "utf8")) as Doc;

async function open(page: Page, doc: Doc, query: Record<string, string> = {}) {
  await page.route(`**${DOC_PATH}`, (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify(doc) }),
  );
  await page.goto(`/e2e.html?${new URLSearchParams({ docUrl: DOC_PATH, ...query })}`);
  await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-ready", "true");
}

function find(doc: Doc, id: string): Block {
  const search = (b: Block): Block | undefined =>
    b.id === id ? b : b.children?.map(search).find((found) => found !== undefined);
  return search(doc.root)!;
}

const block = (page: Page, id: string) => page.locator(`[data-distill-block="${id}"]`);
/** The ref-table sample is in Japanese, the filters-dashboard sample in English. */
const exportButton = (scope: Locator) =>
  scope.getByRole("button", { name: /Export CSV|CSV を書き出す/ });

/** The live region next to the button of a ref table. */
const exportNote = (scope: Locator) => exportButton(scope).locator("..").locator("[aria-live]");

/** Every resolver call so far, in order: the dataset and page asked for, and the query. */
const resolverLog = (page: Page) =>
  page.evaluate(() => {
    const { resolverCalls, resolverQueries } = (window as unknown as E2eWindow).__distill;
    return resolverCalls.map(({ sourceKey, page: index }, i) => ({
      sourceKey,
      page: index,
      ...resolverQueries[i]!,
    }));
  });

/** The file of a table: BOM, the column labels, one line per row. No value here needs quotes. */
const csvOf = (columns: Doc["datasets"][string]["columns"], rows: Row[]) =>
  Buffer.from(
    "\uFEFF" +
      [columns.map((c) => c.label ?? c.key), ...rows.map((row) => columns.map((c) => row[c.key]))]
        .map((record) => `${record.join(",")}\r\n`)
        .join(""),
  );

test("downloads every row of a ref table, asked for page by page", async ({ page }) => {
  const doc = readSample("clean/ref-table");
  const { columns } = doc.datasets.orders!;
  await open(page, doc, { csvExport: "1", rows: "250" });

  const table = block(page, "orders-table");
  const file = await download(page, () => exportButton(table).click());

  // The rows of the Playground's mock resolver (`mockValue`), which does not sort.
  const two = (n: number) => String(n).padStart(2, "0");
  const rows = Array.from({ length: 250 }, (_, i): Row => ({
    orderId: `${columns[0]!.label} ${i + 1}`,
    customer: `${columns[1]!.label} ${i + 1}`,
    plan: `${columns[2]!.label} ${i + 1}`,
    amount: ((i * 7919) % 100000) + 1000,
    orderedAt: `2026-${two((i % 12) + 1)}-${two((i % 28) + 1)}T09:00:00+09:00`,
  }));
  expect(file.filename).toBe(`${find(doc, "orders-table").title}.csv`);
  expect(file.bytes).toEqual(csvOf(columns, rows));

  const exported = (await resolverLog(page)).filter((call) => call.purpose === "export");
  expect(exported.map((call) => call.page)).toEqual([0, 1, 2]);
});

test("announces that a ref export is done", async ({ page }) => {
  await open(page, unfiltered(), { csvExport: "1", rows: "150" });
  const table = block(page, "orders-table");
  await expect(exportNote(table)).toHaveText("");

  await download(page, () => exportButton(table).click());
  await expect(exportNote(table)).toHaveText("CSV exported");
});

test("drops the note of a ref export when the filters or the sort change", async ({ page }) => {
  await open(page, unfiltered(), { csvExport: "1", rows: "10100" });
  const table = block(page, "orders-table");
  const note = exportNote(table);
  const exportTooMany = async () => {
    await download(page, () => exportButton(table).click());
    await expect(note).toHaveText("Only the first 10,000 rows were exported");
  };

  await exportTooMany();
  await toggleRegion(page, "East");
  await expect(note).toHaveText("");
  // Back on the query of that export, the note stays away.
  await toggleRegion(page, "East");
  await expect(note).toHaveText("");

  await exportTooMany();
  await table.locator("thead th button").first().click();
  await expect(note).toHaveText("");
});

const CHANGES: [string, (page: Page, table: Locator) => Promise<void>][] = [
  ["sort", (_, table) => table.locator("thead th button").first().click()],
  ["filters", (page) => toggleRegion(page, "East")],
];
for (const [what, change] of CHANGES) {
  test(`says nothing when a ref export ends after the ${what} changed`, async ({ page }) => {
    await open(page, unfiltered(), { csvExport: "1", rows: "150", delay: "1500" });
    const table = block(page, "orders-table");
    const button = exportButton(table);
    const note = exportNote(table);

    const file = download(page, () => button.click());
    await expect(button).toHaveAttribute("aria-disabled", "true");
    // Every text the live region gets from here on.
    const said = await note.evaluateHandle((el) => {
      const texts: string[] = [];
      new MutationObserver(() => texts.push(el.textContent ?? "")).observe(el, {
        characterData: true,
        childList: true,
        subtree: true,
      });
      return texts;
    });
    await change(page, table);
    await expect(button).toHaveAttribute("aria-disabled", "true"); // the change came first

    await file;
    // The outcome is set after the file is made.
    await expect(button).not.toHaveAttribute("aria-disabled", "true");
    await expect(note).toHaveText("");
    expect((await said.jsonValue()).filter((text) => text !== "")).toEqual([]);
  });
}

test("the export button looks disabled while a ref export runs", async ({ page }) => {
  await open(page, readSample("clean/ref-table"), { csvExport: "1", rows: "150", delay: "1500" });
  const button = exportButton(block(page, "orders-table"));
  const look = () =>
    button.evaluate((el) => {
      const { opacity, cursor, backgroundColor } = getComputedStyle(el);
      return { opacity, cursor, backgroundColor };
    });
  const idle = await look();
  expect(idle).toMatchObject({ opacity: "1", cursor: "pointer" });

  const file = download(page, () => button.click());
  await expect(button).toHaveAttribute("aria-disabled", "true");
  await button.hover();
  expect(await look()).toEqual({ ...idle, opacity: "0.5", cursor: "not-allowed" });
  await file;
});

// ---------------------------------------------------------------------------------------
// The filters-dashboard sample
// ---------------------------------------------------------------------------------------

/** The sample without the default of the year filter, so nothing is filtered at the start. */
function unfiltered(): Doc {
  const doc = readSample("clean/filters-dashboard");
  for (const filter of doc.filters ?? []) delete filter.defaultValue;
  return doc;
}

/** Ticks (or unticks) one region in the filter bar. */
async function toggleRegion(page: Page, region: string) {
  const button = page
    .getByRole("group", { name: "Filters", exact: true })
    .getByRole("button", { name: /^Region/ });
  await button.click();
  await page.getByRole("checkbox", { name: region, exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(button).toHaveAttribute("aria-expanded", "false");
}

test("exports the rows an active filter leaves", async ({ page }) => {
  const doc = unfiltered();
  const { columns, rows: sales = [] } = doc.datasets.sales!;
  const region = String(sales[0]!.region);
  // The table's own order: by date, rows of one date as written.
  const left = sales
    .filter((row) => row.region === region)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  expect(left.length).toBeGreaterThan(0);
  expect(left.length).toBeLessThan(sales.length);
  await open(page, doc, { csvExport: "1" });

  const table = block(page, "sales-table");
  await toggleRegion(page, region);
  await expect(table.locator("tbody tr")).toHaveCount(left.length);
  const file = await download(page, () => exportButton(table).click());
  expect(file.bytes).toEqual(csvOf(columns, left));
});

test("asks the resolver of a ref table for the filtered rows when exporting", async ({ page }) => {
  await open(page, unfiltered(), { csvExport: "1", rows: "150" });
  await toggleRegion(page, "East");
  const asked = async (purpose: string) =>
    (await resolverLog(page)).filter((call) => call.purpose === purpose);
  const filtered = expect.arrayContaining([expect.objectContaining({ id: "region" })]);
  await expect.poll(async () => (await asked("screen")).at(-1)?.filters).toEqual(filtered);
  const onScreen = (await asked("screen")).at(-1)!;

  await download(page, () => exportButton(block(page, "orders-table")).click());

  const exported = await asked("export");
  expect(exported.map((call) => call.page)).toEqual([0, 1]);
  for (const call of exported) {
    expect(call.filters).toEqual(onScreen.filters);
    expect(call.sort).toEqual(onScreen.sort);
  }
});

test("hides the total row while a filter is active, and keeps it out of the file", async ({
  page,
}) => {
  const doc = unfiltered();
  const { columns, rows: sales = [] } = doc.datasets.sales!;
  const region = String(sales[0]!.region);
  const table = find(doc, "sales-table");
  table.props = { ...table.props, totalRow: { label: "Grand total", values: { units: 987654 } } };
  await open(page, doc, { csvExport: "1" });

  const shown = block(page, "sales-table");
  const total = shown.locator("[data-distill-total-row]");
  await expect(total).toContainText("Grand total");

  await toggleRegion(page, region);
  const left = sales.filter((row) => row.region === region).length;
  await expect(shown.locator("tbody tr")).toHaveCount(left);
  await expect(total).toHaveCount(0);
  const file = await download(page, () => exportButton(shown).click());
  const text = file.bytes.toString("utf8");
  expect(text.split("\r\n")).toHaveLength(left + 2); // header, rows, the end of the last line
  expect(text).not.toContain("Grand total");
  expect(text).toContain(columns[0]!.label ?? columns[0]!.key);

  await toggleRegion(page, region);
  await expect(total).toContainText("Grand total");
});

test("a KPI block that names a dataset is not filtered", async ({ page }) => {
  const doc = unfiltered();
  const sales = doc.datasets.sales!.rows!;
  const region = String(sales[0]!.region);
  doc.root.children.unshift({
    id: "kpi-with-data",
    type: "kpi_grid",
    dataset: "sales",
    props: { items: [{ label: "Total units", value: 987654 }] },
  });
  await open(page, doc);

  const root = page.locator("[data-distill-root]");
  const kpi = block(page, "kpi-with-data");
  await expect(kpi).toContainText("987,654");
  const before = await kpi.innerText();

  await toggleRegion(page, region);
  // The filter did reach the dataset.
  await expect(block(page, "sales-table").locator("tbody tr")).toHaveCount(
    sales.filter((row) => row.region === region).length,
  );
  await expect(kpi).toHaveText(before, { useInnerText: true });
  await expect(root).toHaveAttribute("data-distill-errors", "0");
});
