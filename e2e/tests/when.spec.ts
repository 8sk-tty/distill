// `when` on the page (m5.md 3.2): changing only a filter adds and removes blocks, section numbers, TOC
// entries, page breaks, slides and resolver queries, and the three print paths follow the same state.
//  - The document is the filters sample with its own blocks, served with page.route.
//  - `target="print"`, Ctrl+P, report, preview and slides run on e2e.html; button print on e2e-print.html,
//    whose built-in document is swapped at the network level.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { parsePdf } from "../fixtures/pdf.ts";
import { SAMPLES_DIR } from "../fixtures/samples.ts";

const DOC_URL = "/__e2e__/when.json";
const ROOT = "[data-distill-root]";
const READY = `${ROOT}[data-distill-ready="true"]`;
const COPY = "[data-distill-print-copy]";
const PDF_OPTIONS = { format: "A4", preferCSSPageSize: true, printBackground: true } as const;

test.use({ viewport: { width: 1280, height: 900 }, locale: "en-US" });

interface E2eWindow {
  __distill: { resolverQueries: unknown[] };
  __distillParent: { setState(state: unknown): void };
  __printCalls: number;
}

const WHEN = [{ filter: "q", op: "set" }];
const md = (id: string, content: string, extra: object = {}) => ({
  id,
  type: "markdown",
  props: { content },
  ...extra,
});
const section = (id: string, title: string, children: object[], extra: object = {}) => ({
  id,
  type: "section",
  title,
  children,
  ...extra,
});

function document() {
  const sample = JSON.parse(
    readFileSync(join(SAMPLES_DIR, "clean/filters-dashboard.json"), "utf8"),
  );
  const orders = sample.root.children.find((b: { id: string }) => b.id === "orders-table");
  return {
    ...sample,
    report: { toc: true },
    root: {
      id: "root",
      type: "grid",
      children: [
        section("gated", "Gated", [md("alpha", "Alphatext"), orders], { when: WHEN }),
        section("kept", "Kept", [
          md("bravo", "Bravotext"),
          { id: "br", type: "page_break", when: WHEN },
          md("charlie", "Charlietext"),
        ]),
        section("emptied", "Emptied", [
          { id: "g", type: "grid", children: [md("delta", "Deltatext", { when: WHEN })] },
        ]),
      ],
    },
  };
}

const serve = (page: Page) =>
  page.route(`**${DOC_URL}`, (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify(document()) }),
  );

async function open(page: Page, params: Record<string, string> = {}): Promise<void> {
  await serve(page);
  const search = new URLSearchParams({
    scenario: "controlled",
    docUrl: DOC_URL,
    width: "1280",
    ...params,
  });
  await page.goto(`/e2e.html?${search}`);
  await expect(page.locator(READY)).toBeVisible();
}

const search = (page: Page, q: string) =>
  page.evaluate((text) => {
    (window as unknown as E2eWindow).__distillParent.setState({
      switch: {},
      sort: {},
      filters: text ? { q: text } : {},
    });
  }, q);

const headings = (page: Page, scope = ROOT) =>
  page
    .locator(`${scope} h2`)
    .allTextContents()
    .then((all) => all.map((text) => text.replace(/\s+/g, "")));
const tocEntries = (page: Page) =>
  page
    .locator("[data-distill-toc] li")
    .allTextContents()
    .then((all) => all.map((text) => text.replace(/\s+/g, "")));
const queries = (page: Page) =>
  page.evaluate(() => (window as unknown as E2eWindow).__distill.resolverQueries.length);
const pdfPages = async (page: Page) =>
  parsePdf(await page.pdf(PDF_OPTIONS)).map((p) => p.text.replace(/\s+/g, ""));

const HIDDEN = ["Gated", "Alphatext", "Emptied", "Deltatext"];
/** Unset: one page without the hidden blocks. Set: the page break is back and so is everything else. */
function expectUnsetPdf(pages: string[]): void {
  const all = pages.join("");
  expect(all).toContain("Bravotext");
  expect(all).toContain("Charlietext");
  for (const text of HIDDEN) expect(all).not.toContain(text);
  expect(pages.find((p) => p.includes("Bravotext"))).toContain("Charlietext");
}
function expectSetPdf(pages: string[]): void {
  const all = pages.join("");
  for (const text of HIDDEN) expect(all).toContain(text);
  expect(pages.find((p) => p.includes("Bravotext"))).not.toContain("Charlietext");
}

test("report: a filter change alone updates blocks, numbers, TOC and requests", async ({
  page,
}) => {
  await open(page, { mode: "report" });
  await expect.poll(() => headings(page)).toEqual(["1Kept"]);
  await expect.poll(() => tocEntries(page)).toEqual(["1Kept"]);
  await expect(page.locator(ROOT)).not.toContainText("Alphatext");
  expect(await queries(page)).toBe(0);

  await search(page, "a");
  await expect.poll(() => headings(page)).toEqual(["1Gated", "2Kept", "3Emptied"]);
  await expect.poll(() => tocEntries(page)).toEqual(["1Gated", "2Kept", "3Emptied"]);
  await expect(page.locator(ROOT)).toContainText("Deltatext");
  await expect.poll(() => queries(page)).toBeGreaterThan(0);

  await search(page, "");
  await expect.poll(() => headings(page)).toEqual(["1Kept"]);
  await expect(page.locator(ROOT)).not.toContainText("Alphatext");
  await expect(page.locator(READY)).toBeVisible();
});

test("dashboard, uncontrolled: the search box shows and hides the blocks", async ({ page }) => {
  await serve(page);
  await page.goto(`/e2e.html?${new URLSearchParams({ docUrl: DOC_URL, width: "1280" })}`);
  await expect(page.locator(READY)).toBeVisible();
  await expect(page.locator(ROOT)).toContainText("Bravotext");
  await expect(page.locator(ROOT)).not.toContainText("Alphatext");

  const box = page.getByRole("searchbox", { name: "Search" });
  await box.fill("a");
  await expect(page.locator(ROOT)).toContainText("Alphatext");
  await box.fill("");
  await expect(page.locator(ROOT)).not.toContainText("Alphatext");
});

test("slides: hidden blocks have no slide and are not fetched", async ({ page }) => {
  await open(page, { mode: "slides" });
  const deck = page.locator("[data-distill-slides]");
  const count = async () => Number(await deck.getAttribute("data-distill-slides"));
  await expect.poll(count).toBeGreaterThan(0);
  const unset = await count();
  expect(await queries(page)).toBe(0);

  await search(page, "a");
  await expect.poll(count).toBeGreaterThan(unset);
  await expect.poll(() => queries(page)).toBeGreaterThan(0);

  await search(page, "");
  await expect.poll(count).toBe(unset);
});

test("page preview: hidden blocks and breaks take no sheet", async ({ page }) => {
  await open(page, { mode: "report", pagePreview: "1" });
  const sheets = page.locator("[data-distill-preview-paper]");
  // The TOC has its own sheet, the body the other
  await expect(sheets).toHaveCount(2);
  await expect(page.locator(ROOT)).not.toContainText("Alphatext");

  await search(page, "a");
  await expect.poll(() => sheets.count()).toBeGreaterThan(2);

  await search(page, "");
  await expect(sheets).toHaveCount(2);
});

for (const [name, q, check] of [
  ["unset", "", expectUnsetPdf],
  ["set", "a", expectSetPdf],
] as const) {
  test(`target="print", filter ${name}`, async ({ page }) => {
    await open(page, { target: "print" });
    await search(page, q);
    await expect.poll(() => headings(page)).toContain(q ? "1Gated" : "1Kept");
    await expect(page.locator(READY)).toBeVisible();
    check(await pdfPages(page));
  });

  test(`Ctrl+P, filter ${name}`, async ({ page }) => {
    await open(page);
    await search(page, q);
    await expect.poll(() => headings(page)).toContain(q ? "1Gated" : "1Kept");
    await expect(page.locator(READY)).toBeVisible();
    check(await pdfPages(page));
  });

  test(`print button, filter ${name}`, async ({ page }) => {
    const doc = document();
    // The fixture page has one resolver, named "remote".
    doc.datasets.orders.sourceKey = "remote";
    await page.route(/\/e2e-print\/button-print\.json/, (route) =>
      route.fulfill({
        contentType: "text/javascript",
        body: `export default ${JSON.stringify(doc)};`,
      }),
    );
    await page.addInitScript(() => {
      const w = window as unknown as E2eWindow;
      w.__printCalls = 0;
      window.print = () => {
        w.__printCalls++;
      };
    });
    await page.goto("/e2e-print.html?fixture=button-print");
    await expect(page.locator(READY)).toBeVisible();
    if (q) await page.getByRole("searchbox", { name: "Search" }).fill(q);
    await expect.poll(() => headings(page)).toContain(q ? "1Gated" : "1Kept");

    await page.locator("#print-button").click();
    await expect
      .poll(() => page.evaluate(() => (window as unknown as E2eWindow).__printCalls))
      .toBe(1);
    const copy = page.locator(COPY);
    await expect(copy).toContainText("Bravotext");
    if (q) await expect(copy).toContainText("Alphatext");
    else await expect(copy).not.toContainText("Alphatext");
    check(await pdfPages(page));
  });
}

for (const mode of ["dashboard", "report"]) {
  test(`${mode}: a ref to a hidden block is plain text until the filter shows it`, async ({
    page,
  }) => {
    const insight = {
      id: "note",
      type: "insight",
      props: { summary: "Summary", refs: [{ blockId: "target", label: "the-target" }] },
    };
    const children = [md("target", "Targettext", { when: WHEN }), insight];
    const body = JSON.stringify({ ...document(), root: { id: "root", type: "grid", children } });
    await page.route(`**${DOC_URL}`, (route) =>
      route.fulfill({ contentType: "application/json", body }),
    );
    const params = new URLSearchParams({ scenario: "controlled", docUrl: DOC_URL, mode });
    await page.goto(`/e2e.html?${params}`);
    await expect(page.locator(READY)).toBeVisible();
    // A dashboard insight shows its refs only when expanded
    if (mode === "dashboard") await page.getByRole("button", { name: /Summary/ }).click();

    const refs = page.locator("[data-distill-insight-refs]");
    const button = refs.getByRole("button", { name: "the-target" });
    await expect(refs).toContainText("the-target");
    await expect(button).toHaveCount(0);
    await search(page, "x");
    await expect(button).toBeVisible();
    await search(page, "");
    await expect(button).toHaveCount(0);
    await expect(refs).toContainText("the-target");
  });
}
