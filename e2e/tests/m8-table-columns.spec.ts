// A table that cannot be scrolled (print, slides; m8.md 3.10): where equal column widths would cut a number or a
// date, those columns get the width they need. No number, date or header of theirs is cut.
import { expect, test, type Page } from "@playwright/test";
import { parsePdf } from "../fixtures/pdf.ts";
import { e2eUrl } from "../fixtures/samples.ts";

const DOC_PATH = "/e2e-fixtures/table-columns.json";

const amount = (key: string, label: string, format?: object) => ({
  key,
  label,
  type: "number",
  format,
});
const NAME = { key: "name", label: "Name", type: "string" };
const DUE = { key: "due", label: "Due", type: "date", format: { dateStyle: "long" } };
const KINDS = [
  NAME,
  DUE,
  amount("usd", "USD", { style: "currency", currency: "USD" }),
  amount("jpy", "JPY", { style: "currency", currency: "JPY" }),
  amount("neg", "Change"),
  amount("pct", "Share", { style: "percent", minimumFractionDigits: 2 }),
];
const AT = {
  key: "at",
  label: "At",
  type: "datetime",
  format: { dateStyle: "medium", timeStyle: "short" },
};
/** A datetime among enough columns that equal widths would cut the amounts. */
const WITH_TIME = [NAME, DUE, AT, ...KINDS.slice(2, 5)];
const row = (i: number) => ({
  name: `Store ${i}`,
  due: "2026-12-28",
  usd: 1234567.89,
  jpy: 1234567,
  neg: -1234567.89,
  pct: -12.3456,
  at: "2026-12-28T23:45:00Z",
  city: "Town",
  zone: "North",
  area: "East",
  team: "Blue",
});
const TOTAL = { values: { usd: 9876543.21, jpy: 9876543, neg: -9876543.21 } };

const docOf = (
  locale: string,
  columns: { key: string }[],
  table: object = { totalRow: TOTAL },
) => ({
  version: "1",
  meta: { title: "Columns", locale },
  datasets: {
    d: {
      type: "inline",
      columns,
      rows: [1, 2, 3].map((i) => {
        const all: Record<string, unknown> = row(i);
        return Object.fromEntries(columns.map((c) => [c.key, all[c.key] ?? 1234567.89]));
      }),
    },
  },
  root: {
    id: "root",
    type: "grid",
    children: [{ id: "t", type: "table", dataset: "d", props: table }],
  },
});

async function open(page: Page, doc: object, options: Record<string, string>) {
  await page.addInitScript(() => {
    window.print = () => {};
  });
  await page.setViewportSize({ width: 794, height: 1123 });
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: doc }));
  await page.goto(
    e2eUrl("clean/pie-chart", options) +
      `&scenario=controlled&docUrl=${encodeURIComponent(DOC_PATH)}`,
  );
  await expect(page.locator("[data-distill-ready]").first()).toHaveAttribute(
    "data-distill-ready",
    "true",
  );
}

type Route = "direct" | "button" | "ctrl-p";

/** Brings up the printed table by one of the print routes and returns its block's selector. */
async function print(page: Page, doc: object, route: Route, mode = "report") {
  const block = '[data-distill-block="t"]';
  await open(page, doc, { mode, ...(route === "direct" ? { target: "print" } : {}) });
  if (route === "button")
    await page.evaluate(() => {
      void (window as unknown as { __distillParent: { print(): void } }).__distillParent.print();
    });
  if (route === "ctrl-p") await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({ media: "print" });
  const scope = route === "button" ? `[data-distill-print-copy] ${block}` : block;
  await expect(page.locator(`${scope} tbody tr`).first()).toBeVisible();
  return scope;
}

/** For each table of the block: the header / cell texts that are cut, the cell widths and the `col` count. */
const read = (page: Page, scope: string, measured: number[]) =>
  page.locator(`${scope} table`).evaluateAll(
    (tables, columns) =>
      tables.map((table) => {
        const rows = [...table.querySelectorAll("tr")];
        const cells = rows.flatMap((tr) =>
          tr.children.length > 1
            ? columns.map((i) => tr.children[i] as HTMLElement).filter(Boolean)
            : [],
        );
        return {
          cut: cells.filter((c) => c.scrollWidth > c.clientWidth).map((c) => c.textContent),
          widths: [...rows.at(-1)!.children].map((c) => (c as HTMLElement).offsetWidth),
          cols: table.querySelectorAll("col").length,
          rowHeight: rows.at(-1)!.offsetHeight,
        };
      }),
    measured,
  );

async function expectWhole(page: Page, scope: string, columns: { type?: string }[]) {
  const measured = columns.flatMap((c, i) => (c.type === "string" ? [] : [i]));
  const tables = await read(page, scope, measured);
  expect(tables.length).toBeGreaterThan(0);
  for (const table of tables) {
    expect(table.cut).toEqual([]);
    expect(table.cols).toBe(columns.length);
    // the total row is a table of its own: its columns line up with the body's
    for (const [i, width] of table.widths.entries())
      expect(Math.abs(width - tables[0]!.widths[i]!)).toBeLessThanOrEqual(1);
  }
}

for (const route of ["direct", "button", "ctrl-p"] as const) {
  test(`print (${route}) cuts no amount, percent or date`, async ({ page }) => {
    const scope = await print(page, docOf("en-US", KINDS), route);
    await expectWhole(page, scope, KINDS);
  });
}

test("print cuts no Japanese date or yen amount", async ({ page }) => {
  const scope = await print(page, docOf("ja-JP", KINDS), "direct");
  await expectWhole(page, scope, KINDS);
});

test("print cuts no amount beside a datetime", async ({ page }) => {
  const scope = await print(page, docOf("en-US", WITH_TIME), "direct");
  await expectWhole(page, scope, WITH_TIME);
});

test("print leaves a table that was not cut without column widths", async ({ page }) => {
  const columns = [NAME, DUE, amount("a", "A"), amount("b", "B")];
  const scope = await print(page, docOf("en-US", columns, {}), "direct");
  const [table] = await read(page, scope, [1, 2, 3]);
  expect(table!.cols).toBe(0);
});

test("the 10-column sample table keeps its amounts on A4", async ({ page }) => {
  await page.setViewportSize({ width: 794, height: 1123 });
  await page.goto(e2eUrl("clean/table-features", { target: "print" }));
  await expect(page.locator("[data-distill-ready]").first()).toHaveAttribute(
    "data-distill-ready",
    "true",
  );
  await page.emulateMedia({ media: "print" });
  // q1 to q4 and the date they were opened
  const numbers = await page
    .locator('[data-distill-block="frozen"] tbody tr')
    .evaluateAll((rows) => {
      const cells = rows.flatMap((tr) => [3, 4, 5, 6, 7].map((i) => tr.children[i] as HTMLElement));
      return {
        all: cells.length,
        cut: cells.filter((c) => c.scrollWidth > c.clientWidth).map((c) => c.textContent),
      };
    });
  expect(numbers.all).toBeGreaterThan(0);
  expect(numbers.cut).toEqual([]);
});

const SLIDE_COLUMNS = [
  NAME,
  DUE,
  ...["a", "b", "c", "d", "e", "f"].map((key) =>
    amount(key, key.toUpperCase(), { style: "currency", currency: "USD" }),
  ),
];

for (const route of ["screen", "direct", "button", "ctrl-p"] as const) {
  test(`slides (${route}) cut no amount or date and keep their row height`, async ({ page }) => {
    const doc = docOf("en-US", SLIDE_COLUMNS, {});
    let scope = '[data-distill-slide] [data-distill-block="t"]';
    if (route === "screen") await open(page, doc, { mode: "slides" });
    else scope = await print(page, doc, route, "slides");
    await expectWhole(page, scope, SLIDE_COLUMNS);
    const [table] = await read(page, scope, []);
    expect(table!.rowHeight).toBe(36);
  });
}

/** The amounts of `docOf`, whole, as the PDF prints them. */
const AMOUNT = "1,234,567.89";
const usd = (key: string, label: string) =>
  amount(key, label, { style: "currency", currency: "USD" });

/** The text of the printed PDF, lines joined, without spaces. */
const pdfText = async (page: Page) =>
  parsePdf(await page.pdf({ format: "A4", preferCSSPageSize: true, printBackground: true }))
    .flatMap((p) => p.lines.map((l) => l.text))
    .join("\n");

/** Every amount of the rows is in the PDF text in full: 3 rows of each amount column. */
async function expectAmountsInPdf(page: Page, amounts: number) {
  const text = await pdfText(page);
  expect(text.split(`$${AMOUNT}`).length - 1).toBe(3 * amounts);
}

const LONG_HEADER = "Average revenue per active customer";
const LONG_HEADERS = [NAME, DUE, ...["a", "b", "c", "d"].map((k) => usd(k, LONG_HEADER))];

for (const mode of ["report", "slides"]) {
  test(`long headers give way to the amounts (${mode})`, async ({ page }) => {
    const text = (key: string) => ({ key, label: "Place", type: "string" });
    // On slides it takes ten columns for equal widths to cut an amount.
    const columns =
      mode === "slides"
        ? [...LONG_HEADERS, ...["city", "zone", "area", "team"].map(text)]
        : LONG_HEADERS;
    await print(page, docOf("en-US", columns, {}), "direct", mode);
    await expectAmountsInPdf(page, columns.filter((c) => c.type === "number").length);
  });
}

test("slides cut long headers before a name that equal widths showed", async ({ page }) => {
  const keys = ["a", "b", "c", "d", "e", "f", "g"];
  const columns = [NAME, ...keys.map((k) => usd(k, LONG_HEADER))];
  const doc = docOf("en-US", columns, {});
  // One amount a little wider than the equal width, and names that fit it.
  doc.datasets.d.rows.forEach((r, i) => {
    r.name = `Northwest hub ${i + 1}`;
    if (i === 0) r.a = 1234567890.12;
  });
  const scope = await print(page, doc, "direct", "slides");
  const [table] = await read(page, scope, [0, 1, 2, 3, 4, 5, 6, 7]);
  const cut = table!.cut.filter((text) => !text?.startsWith(LONG_HEADER));
  expect(cut).toEqual([]);
  expect(table!.cols).toBe(columns.length);
});

const LABEL = "Grand total of all regions";
const YEAR = { key: "due", label: "Due", type: "date", format: { dateStyle: "long" } };

test("slides give the first column the width of its total label", async ({ page }) => {
  const columns = [YEAR, NAME, ...["a", "b", "c", "d", "e", "f"].map((k) => usd(k, k))];
  const doc = docOf("en-US", columns, { totalRow: { label: LABEL, values: { a: 1 } } });
  const scope = await print(page, doc, "direct", "slides");
  const label = page.locator(`${scope} th`, { hasText: LABEL });
  await expect(label).toBeVisible();
  expect(await label.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await expectAmountsInPdf(page, 6);
});

test("print wraps long datetimes rather than cutting the amounts", async ({ page }) => {
  const long = (key: string) => ({
    key,
    label: "At",
    type: "datetime",
    format: { dateStyle: "full", timeStyle: "long" },
  });
  const columns = [NAME, long("at"), ...["a", "b", "c", "d"].map((k) => usd(k, k))];
  await print(page, docOf("en-US", columns, {}), "direct");
  await expectAmountsInPdf(page, 4);
});
