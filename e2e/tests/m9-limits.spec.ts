// M9 (docs/design/v1/m9.md 3.1, 3.4, 3.7): what the limits cut, and what the reader is told about it, in a real
// browser: on screen, in the three print paths and in slides. The documents are built here; the page is
// e2e/fixtures/limits/page.js, which passes `limits` to the renderer.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { parsePdf } from "../fixtures/pdf.ts";

const ROOT = "[data-distill-root]";
const READY = `${ROOT}[data-distill-ready="true"]`;
const SLIDE = "[data-distill-slide]";
const PAGE_PATH = "/e2e-fixtures/limits.html";
const DOC_PATH = "/e2e-fixtures/limits.json";
const API = "https://data.example.test/api/sales.json";
const SCRIPT = `/@fs${join(import.meta.dirname, "../fixtures/limits/page.js")}`;

const ROWS_CUT = "Too much data. Rows shown, from the top: 3";
const VALUES_CUT = "Too much data. Some columns or values are not shown";
const FILTERS_CUT = "Filters not applied to some or all data: 1. The data shown may be unfiltered";
const BLOCKS_CUT = "Too many blocks. Blocks not shown:";
const CHART_LIMIT = "Not shown: the document has too many charts";
const TOO_MANY_POINTS = "Not shown: this chart has too many data points";

const columns = [
  { key: "region", label: "Region", type: "string" },
  { key: "sales", label: "Sales", type: "number" },
];
const rowsOf = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ region: `region-${i + 1}`, sales: i + 1 }));
const chart = (id: string, dataset: string) => ({
  id,
  type: "chart",
  title: `Chart ${id}`,
  dataset,
  props: { chartType: "bar", x: "region", series: [{ field: "sales" }] },
});
const table = (id: string, dataset: string) => ({
  id,
  type: "table",
  title: `Table ${id}`,
  dataset,
});
const documentOf = (
  datasets: Record<string, object>,
  children: object[],
  filters: object[] = [],
) => ({
  version: "1",
  meta: { title: "Limits", locale: "en-US" },
  datasets,
  filters,
  root: { id: "root", type: "grid", children },
});
const search = (id: string, dataset: string) => ({
  id,
  type: "search",
  label: `Search ${id}`,
  bindings: [{ dataset, field: "region" }],
});

/** A url dataset of 5 rows, one of them with an over-long region: cut to 3 rows and one null. */
const urlDoc = documentOf({ api: { type: "url", url: API, columns } }, [
  table("orders", "api"),
  chart("revenue", "api"),
]);
const urlRows = rowsOf(5).map((row, i) => (i === 0 ? { ...row, region: "x".repeat(200) } : row));
const URL_LIMITS = { maxRowsPerDataset: 3, maxStringLength: 100 };

/** Every notice at once. All but the url ones come from the parser. */
const allDoc = documentOf(
  { big: { type: "inline", columns, rows: rowsOf(5) }, api: { type: "url", url: API, columns } },
  [
    table("cut", "big"),
    table("fetched", "api"),
    chart("first", "big"),
    chart("over", "big"),
    table("dropped", "big"),
  ],
  [search("kept", "big"), search("lost", "big")],
);
const ALL_LIMITS = { ...URL_LIMITS, maxFilters: 1, maxCharts: 1, maxBlocks: 5 };
const ALL_TEXTS = [ROWS_CUT, VALUES_CUT, FILTERS_CUT, BLOCKS_CUT, CHART_LIMIT];

/** Never answered: a slide plans an image from its `width` and `height`. */
const PICTURE = "https://data.example.test/picture.png";

const block = (page: Page, id: string) => page.locator(`[data-distill-block="${id}"]`);

async function open(
  page: Page,
  doc: object,
  limits: object,
  query: Record<string, string> = {},
  /** The rows of the url dataset are not answered before this resolves. */
  gate: Promise<void> = Promise.resolve(),
): Promise<void> {
  // a playground page with its script swapped: the dev server's HTML carries the preamble the sources need
  await page.route(`**${PAGE_PATH}*`, async (route) => {
    const url = new URL("/slides-gaps.html", route.request().url()).href;
    const response = await route.fetch({ url });
    const body = (await response.text()).replace("/src/e2e/slides-gaps.tsx", SCRIPT);
    await route.fulfill({ response, body });
  });
  await page.route(`**${DOC_PATH}`, (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify(doc) }),
  );
  await page.route(API, async (route) => {
    await gate;
    await route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      contentType: "application/json",
      body: JSON.stringify({ rows: urlRows }),
    });
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  const params = new URLSearchParams({ doc: DOC_PATH, limits: JSON.stringify(limits), ...query });
  await page.goto(`${PAGE_PATH}?${params}`);
}

const codes = (page: Page) =>
  page.evaluate(() => (window as unknown as { __limits: { codes: string[] } }).__limits.codes);

async function expectAccessible(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .include(ROOT)
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    results.violations.map((v) => ({ rule: v.id, nodes: v.nodes.map((n) => n.target.join(" ")) })),
  ).toEqual([]);
}

/** The text of the PDF that `route` prints. `page.pdf()` fires `beforeprint`, so it stands for Ctrl+P. */
async function printed(
  page: Page,
  route: "button" | "direct" | "ctrl-p",
  doc: object,
  limits: object,
  query: Record<string, string> = {},
) {
  await page.addInitScript(() => {
    const w = window as unknown as { __printCalls: number };
    w.__printCalls = 0;
    window.print = () => void (w.__printCalls += 1);
  });
  await open(page, doc, limits, route === "direct" ? { ...query, target: "print" } : query);
  await expect(page.locator(READY)).toHaveCount(1, { timeout: 30_000 });
  // the page's own print button is not part of the document
  await page.addStyleTag({ content: "@media print { #print-button { display: none } }" });
  if (route === "button") {
    await page.locator("#print-button").click();
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __printCalls: number }).__printCalls))
      .toBe(1);
  }
  return parsePdf(await page.pdf({ preferCSSPageSize: true, printBackground: true }));
}

const squeeze = (text: string) => text.replace(/\s/g, "");
const textOf = (pdf: { text: string }[]) => squeeze(pdf.map((p) => p.text).join(""));

test("url rows and values are cut: notices under each block, the codes, and a CSV of the rows in use", async ({
  page,
}) => {
  await open(page, urlDoc, URL_LIMITS);
  await expect(page.locator(READY)).toBeVisible();
  for (const id of ["orders", "revenue"]) {
    await expect(block(page, id).getByText(ROWS_CUT)).toBeVisible();
    await expect(block(page, id).getByText(VALUES_CUT)).toBeVisible();
  }
  await expect(block(page, "orders").locator("tbody tr")).toHaveCount(3);
  await expect(page.locator(`${ROOT} [role="alert"]`)).toHaveCount(0);
  expect(await codes(page)).toEqual(
    expect.arrayContaining(["dataset_rows_truncated", "string_too_long"]),
  );

  const download = page.waitForEvent("download");
  await block(page, "orders")
    .getByRole("button", { name: /Export CSV/ })
    .click();
  const csv = await readFile(await (await download).path(), "utf8");
  expect(csv.trim().split("\n")).toHaveLength(4);
  expect(csv).not.toContain("Too much data");
  expect(csv).not.toContain("region-4");

  await expectAccessible(page);
});

for (const route of ["button", "direct", "ctrl-p"] as const) {
  test(`print (${route}): the notices of a cut url dataset are on the paper`, async ({ page }) => {
    const text = textOf(await printed(page, route, urlDoc, URL_LIMITS));
    // once under each of the two blocks
    expect(text.split(squeeze(ROWS_CUT))).toHaveLength(3);
    expect(text.split(squeeze(VALUES_CUT))).toHaveLength(3);
  });
}

test("too many points: a message in place of the chart, ready at once, and a filter brings it back", async ({
  page,
}) => {
  const doc = documentOf(
    { big: { type: "inline", columns, rows: rowsOf(5) } },
    [chart("revenue", "big")],
    [search("q", "big")],
  );
  await open(page, doc, { maxPointsPerChart: 4 });
  // far less than the page's readyTimeout of 60 s
  await expect(page.locator(READY)).toBeVisible({ timeout: 10_000 });
  await expect(block(page, "revenue")).toContainText(TOO_MANY_POINTS);
  await expect(block(page, "revenue").locator("svg.recharts-surface")).toHaveCount(0);
  expect(await codes(page)).toEqual(["chart_points_limit_exceeded"]);

  await page.getByRole("searchbox", { name: "Search q" }).fill("region-1");
  await expect(block(page, "revenue").locator("svg.recharts-surface").first()).toBeVisible();
  await expect(block(page, "revenue")).not.toContainText(TOO_MANY_POINTS);
});

test("print of a chart with too many points does not wait for readyTimeout", async ({ page }) => {
  const doc = documentOf({ big: { type: "inline", columns, rows: rowsOf(5) } }, [
    chart("revenue", "big"),
  ]);
  const pdf = await printed(page, "button", doc, { maxPointsPerChart: 4 });
  expect(textOf(pdf)).toContain(squeeze(TOO_MANY_POINTS));
});

/** Every block and notice of every slide is inside its slide, and no block covers another. */
const misplaced = (page: Page) =>
  page.evaluate((slideSelector) => {
    const out: string[] = [];
    for (const slide of document.querySelectorAll<HTMLElement>(slideSelector)) {
      const frame = slide.getBoundingClientRect();
      if (frame.height === 0) continue;
      const blocks = [...slide.querySelectorAll<HTMLElement>("[data-distill-block]")];
      const boxes = blocks
        .filter((el) => !blocks.some((other) => other !== el && el.contains(other)))
        .map((el) => ({ id: el.dataset.distillBlock!, box: el.getBoundingClientRect() }));
      for (const el of slide.querySelectorAll<HTMLElement>("[data-distill-block] p")) {
        if (!el.textContent?.startsWith("Too much data")) continue;
        const bottom = el.getBoundingClientRect().bottom;
        if (bottom > frame.bottom + 1) out.push(`${el.textContent} outside its slide`);
      }
      for (const [i, a] of boxes.entries()) {
        if (a.box.bottom > frame.bottom + 1) out.push(`${a.id} outside its slide`);
        for (const b of boxes.slice(i + 1)) {
          const over =
            Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left) > 1 &&
            Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top) > 1;
          if (over) out.push(`${a.id} covers ${b.id}`);
        }
      }
    }
    return out;
  }, SLIDE);

test("slides: the notices of a block fit on its slide", async ({ page }) => {
  await open(page, urlDoc, URL_LIMITS, { mode: "slides" });
  await expect(page.locator(READY)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(ROWS_CUT).filter({ visible: true }).first()).toBeVisible();
  await expect.poll(() => misplaced(page)).toEqual([]);
});

/**
 * Charts of a url dataset, each with an image that fills the rest of its slide: the notice the cut adds to a chart
 * takes the pair apart, so chart 4 moves from the fourth slide to a later one.
 */
const movingDoc = documentOf({ api: { type: "url", url: API, columns } }, [
  {
    id: "pairs",
    type: "stack",
    children: [1, 2, 3, 4].flatMap((i) => [
      chart(`c${i}`, "api"),
      { id: `i${i}`, type: "image", props: { src: PICTURE, alt: "", width: 100, height: 200 } },
    ]),
  },
]);

/** The fourth slide of `movingDoc`, on screen while its rows are still on their way. */
async function onFourthSlide(page: Page) {
  let answer = () => {};
  const gate = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await open(page, movingDoc, { maxRowsPerDataset: 3 }, { mode: "slides" }, gate);
  const deck = page.locator("[data-distill-slides]");
  await expect(deck).toHaveAttribute("data-distill-slides", "4");
  await page.locator("[data-distill-slide-box]").focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
  await expect(block(page, "c4")).toBeVisible();
  return { deck, answer: () => answer() };
}

test("slides: rows that are cut after the reader arrived keep them on the same block", async ({
  page,
}) => {
  const { deck, answer } = await onFourthSlide(page);
  answer();
  await expect(deck).toHaveAttribute("data-distill-slides", "8");
  await expect(page.getByText(ROWS_CUT).filter({ visible: true })).toHaveCount(1);
  await expect(block(page, "c4")).toBeVisible();
});

test("slides: a reader who moves on before the cut rows arrive is not pulled back", async ({
  page,
}) => {
  const { deck, answer } = await onFourthSlide(page);
  await page.keyboard.press("ArrowLeft");
  await expect(block(page, "c3")).toBeVisible();
  answer();
  await expect(deck).toHaveAttribute("data-distill-slides", "8");
  await expect(block(page, "c3")).toBeVisible();
  await expect(block(page, "c4")).toBeHidden();
});

test("slides in print: the notices of a block fit on its page", async ({ page }) => {
  const pdf = await printed(page, "direct", urlDoc, URL_LIMITS, { mode: "slides" });
  await page.emulateMedia({ media: "print" });
  expect(await misplaced(page)).toEqual([]);
  expect(textOf(pdf).split(squeeze(ROWS_CUT)).length).toBeGreaterThanOrEqual(3);
  // no notice about the whole document, so no extra page
  expect(pdf).toHaveLength(await page.locator(SLIDE).count());
});

// The rest needs the parser's side of the limits (`truncated`, `charts_limit_exceeded`).

test("every notice on one page, and axe over them", async ({ page }) => {
  await open(page, allDoc, ALL_LIMITS);
  await expect(page.locator(READY)).toBeVisible();
  for (const text of ALL_TEXTS) await expect(page.getByText(text).first()).toBeVisible();
  await expect(block(page, "cut").getByText(ROWS_CUT)).toBeVisible();
  // A placeholder has no block id. Only the second chart has one: the first is drawn.
  await expect(block(page, "first")).toBeVisible();
  await expect(block(page, "over")).toHaveCount(0);
  await expect(page.getByText(CHART_LIMIT)).toHaveCount(1);
  await expect(block(page, "dropped")).toHaveCount(0);
  await expect(page.locator(`${ROOT} [role="alert"]`)).toHaveCount(0);
  await expectAccessible(page);
});

for (const route of ["button", "direct", "ctrl-p"] as const) {
  test(`print (${route}): every notice is on the paper`, async ({ page }) => {
    const text = textOf(await printed(page, route, allDoc, ALL_LIMITS));
    for (const notice of ALL_TEXTS) expect(text).toContain(squeeze(notice));
  });
}

test("slides: document notices are outside the stage on screen", async ({ page }) => {
  await open(page, allDoc, ALL_LIMITS, { mode: "slides" });
  await expect(page.locator(READY)).toBeVisible({ timeout: 30_000 });
  for (const text of [FILTERS_CUT, BLOCKS_CUT]) {
    await expect(page.getByText(text)).toBeVisible();
    await expect(page.locator(SLIDE).getByText(text)).toHaveCount(0);
  }
});

test("slides in print: document notices are on one extra last page", async ({ page }) => {
  const pdf = await printed(page, "direct", allDoc, ALL_LIMITS, { mode: "slides" });
  expect(pdf).toHaveLength((await page.locator(SLIDE).count()) + 1);
  const last = squeeze(pdf.at(-1)!.text);
  for (const text of [FILTERS_CUT, BLOCKS_CUT]) expect(last).toContain(squeeze(text));
});

test("slides in print with no slide: the filter summary keeps its margin and its page", async ({
  page,
}) => {
  const doc = {
    ...allDoc,
    filters: [
      {
        ...search("kept", "big"),
        type: "select",
        options: ["region-1", "region-2"],
        defaultValue: "region-1",
      },
      search("lost", "big"),
    ],
    root: { ...allDoc.root, when: [{ filter: "kept", op: "eq", value: "region-2" }] },
  };
  const pdf = await printed(page, "direct", doc, ALL_LIMITS, { mode: "slides" });
  await expect(page.locator(SLIDE)).toHaveCount(0);
  expect(pdf).toHaveLength(2);
  expect(squeeze(pdf[0]!.text)).toContain(squeeze("Search kept"));
  expect(squeeze(pdf[1]!.text)).toContain(squeeze(FILTERS_CUT));
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("[data-distill-filter-summary]")).toHaveCSS("margin-left", "32px");
});
