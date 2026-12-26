// Sparklines in table cells (m4.md §3.10) in a real browser: 200 rows, the accessible names, the CSV,
// print, the card view and axe.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { download } from "../fixtures/download.ts";
import { e2eUrl } from "../fixtures/samples.ts";
import { WIDE_DOC } from "../fixtures/sparklines.ts";

const SAMPLE = "clean/m4-sparklines";
const DOC_PATH = "/sparklines-wide-doc.json";

const ready = (page: Page) =>
  expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-ready", "true");
const block = (page: Page, id: string) => page.locator(`[data-distill-block="${id}"]`);
const figures = (scope: Page | Locator) => scope.locator("svg[data-distill-sparkline]");

async function openWide(page: Page, params: Record<string, string> = {}, doc = WIDE_DOC) {
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: doc }));
  await page.goto(`/e2e.html?${new URLSearchParams({ docUrl: DOC_PATH, ...params })}`);
  await ready(page);
}

/** Every figure is 96x20 and lies inside its cell (not clipped by it). */
async function expectWholeFigures(scope: Locator) {
  const clipped = await figures(scope).evaluateAll((svgs) =>
    svgs.flatMap((svg) => {
      const box = svg.getBoundingClientRect();
      const cell = (svg.closest("td") as HTMLElement).getBoundingClientRect();
      const whole =
        Math.round(box.width) === 96 &&
        Math.round(box.height) === 20 &&
        box.left >= cell.left - 0.5 &&
        box.right <= cell.right + 0.5;
      return whole ? [] : [{ w: box.width, h: box.height, cell: cell.width }];
    }),
  );
  expect(clipped).toEqual([]);
}

/**
 * Every figure lies inside its cell and inside whatever clips within the cell (the text wrapper beside a
 * row detail toggle), and its end dot is big enough to see. It may be smaller than 96px.
 */
async function expectShrunkFigures(scope: Locator) {
  const bad = await figures(scope).evaluateAll((svgs) =>
    svgs.flatMap((svg) => {
      const cell = svg.closest("td") as HTMLElement;
      const dot = svg.querySelector("circle");
      const boxes = [svg, ...(dot ? [dot] : [])].map((e) => e.getBoundingClientRect());
      const clips: Element[] = [];
      for (let e = svg.parentElement; e && e !== cell.parentElement; e = e.parentElement)
        if (e === cell || getComputedStyle(e).overflowX !== "visible") clips.push(e);
      const outside = clips.some((clip) => {
        const c = clip.getBoundingClientRect();
        return boxes.some((b) => b.left < c.left - 0.5 || b.right > c.right + 0.5);
      });
      const hidden = dot !== null && (boxes[1]?.width ?? 0) < 0.9;
      return outside || hidden
        ? [{ outside, dot: boxes[1]?.width, svg: boxes[0]?.width, cell: cell.clientWidth }]
        : [];
    }),
  );
  expect(bad).toEqual([]);
}

/** The wide document with other table props and layout. */
function variant(props: object, layout?: object) {
  const doc = structuredClone(WIDE_DOC);
  const table = doc.root.children[0]!;
  Object.assign(table.props, props);
  if (layout) Object.assign(table, { layout });
  return doc;
}

const HALF = { colSpan: 6 };
/** The printable width of A4 portrait, and of a half-width cell on it. */
const PAGE_WIDTH = 702;
const HALF_WIDTH = 343;

// WCAG rules on the block itself: the bare e2e page has no landmarks or level-one heading.
const axe = async (page: Page, id: string) =>
  (
    await new AxeBuilder({ page })
      .include(`[data-distill-block="${id}"]`)
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze()
  ).violations;

test("200 rows draw a line and a bar figure each, named by their values", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(e2eUrl(SAMPLE));
  await ready(page);
  const table = block(page, "sp-table");
  await expect(table.locator("tbody tr")).toHaveCount(200);
  await expect(figures(table)).toHaveCount(400);
  const first = table.locator("tbody tr").first();
  await expect(figures(first).first()).toHaveAttribute(
    "aria-label",
    "12 months: 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31",
  );
  await expect(figures(first).last()).toHaveAttribute("aria-label", "Last 4: 28, 29, 30, 31");
  await expect(first.getByRole("img")).toHaveCount(2);
  // The figure does not stretch the row.
  expect((await first.boundingBox())?.height).toBe(36);
  await expectWholeFigures(table);
  // No sort button on a sparkline header.
  await expect(table.getByRole("button", { name: /12 months|Last 4/ })).toHaveCount(0);
  expect(await axe(page, "sp-table")).toEqual([]);
});

test("compact density keeps the 29px row", async ({ page }) => {
  await page.goto(`${e2eUrl(SAMPLE)}&density=compact`);
  await ready(page);
  const first = block(page, "sp-table").locator("tbody tr").first();
  expect((await first.boundingBox())?.height).toBe(29);
});

test("the CSV has the displayed data columns and no sparkline column", async ({ page }) => {
  await openWide(page, { csvExport: "1" });
  const table = block(page, "wide-table");
  // Without `props.columns`: the sources (M1..M4) are not shown and the sparklines go last.
  await expect(table.locator("thead th")).toHaveText([
    /^Name/,
    ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => new RegExp(`^C${n}`)),
    "Trend",
    "Bars",
  ]);
  const file = await download(page, () =>
    table.getByRole("button", { name: /Export CSV/ }).click(),
  );
  const header = file.bytes.toString("utf8").split("\r\n")[0];
  expect(header).toBe("\uFEFFName,C1,C2,C3,C4,C5,C6,C7,C8");
});

test("print draws every figure whole, with the total row aligned", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 1000 });
  await page.emulateMedia({ media: "print" });
  await openWide(page, { target: "print" });
  const table = block(page, "wide-table");
  await expect(figures(table)).toHaveCount(24);
  await expectWholeFigures(table);
  const lefts = (selector: string) =>
    table
      .locator(selector)
      .evaluateAll((cells) => cells.map((c) => Math.round(c.getBoundingClientRect().left)));
  expect(await lefts("table:not([data-distill-table]) tr > *")).toEqual(await lefts("thead th"));
});

for (const [name, columns] of [
  ["5 data columns and 2 sparklines", ["name", "c1", "c2", "c3", "c4", "trend", "bars"]],
  ["every column", undefined],
] as const) {
  test(`half-width print (dashboard), ${name}: figures shrink and data columns keep their share`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: PAGE_WIDTH, height: 1000 });
    await page.emulateMedia({ media: "print" });
    await openWide(page, { target: "print" }, variant(columns ? { columns } : {}, HALF));
    const table = block(page, "wide-table");
    const own = table.locator("table[data-distill-table]");
    expect(Math.round((await own.boundingBox())!.width)).toBe(HALF_WIDTH);
    await expectShrunkFigures(table);
    const widths = await table
      .locator("thead th")
      .evaluateAll((cells) => cells.map((c) => c.getBoundingClientRect().width));
    expect(Math.min(...widths)).toBeGreaterThan(HALF_WIDTH / widths.length - 1);
  });
}

test("half-width print: figures keep their size when the widths fit", async ({ page }) => {
  await page.setViewportSize({ width: PAGE_WIDTH, height: 1000 });
  await page.emulateMedia({ media: "print" });
  const doc = variant({ columns: ["name", "c1", "c2", "c3", "trend"] }, HALF);
  await openWide(page, { target: "print" }, doc);
  await expectWholeFigures(block(page, "wide-table"));
});

test("a first-column sparkline beside a row detail toggle is not clipped", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  // Enough columns that the table scrolls, so that each one is at its 120px minimum.
  const columns = ["trend", "name", "c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8"];
  const doc = variant({ columns, rowDetail: { columns: ["m1"] } });
  await openWide(page, {}, doc);
  const table = block(page, "wide-table");
  await expect(table.locator("tbody button[aria-expanded]")).toHaveCount(12);
  await expectShrunkFigures(table);
});

test("narrow screen: cards show `label: figure` and pass axe", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const doc = structuredClone(WIDE_DOC);
  Object.assign(doc.root.children[0]!.props, { mobile: "cards" });
  await openWide(page, {}, doc);
  const card = block(page, "wide-table").locator("[data-distill-card]").first();
  await expect(card.locator("dt").filter({ hasText: "Trend" })).toBeVisible();
  await expect(figures(card)).toHaveCount(2);
  expect(await axe(page, "wide-table")).toEqual([]);
});

// A table in a printed horizontal stack is narrower than a flow half: its column widths follow the real width.
const inStack = (count: number, wrap: (node: object, i: number) => object, layout?: object) => {
  const doc = structuredClone(WIDE_DOC);
  const table = doc.root.children[0]!;
  Object.assign(table.props, { columns: ["name", "c1", "c2", "c3", "trend"] });
  const children = Array.from({ length: count }, (_, i) =>
    wrap({ ...table, id: i === 0 ? table.id : `table-${i}` }, i),
  );
  const stack = { id: "row", type: "stack", props: { direction: "horizontal" }, children };
  if (layout) Object.assign(stack, { layout });
  return { ...doc, root: { ...doc.root, children: [stack] } } as unknown as typeof WIDE_DOC;
};
const column = (i: number, children: object[]) => ({
  id: `col-${i}`,
  type: "stack",
  props: { direction: "vertical" },
  children,
});
const chartOf = (i: number) => ({
  id: `chart-${i}`,
  type: "chart",
  dataset: "wide",
  props: { chartType: "bar", x: "name", series: [{ field: "c1" }] },
});

for (const [name, doc] of [
  ["a 3-stack", inStack(3, (node) => node)],
  ["a 2-stack inside a half cell", inStack(2, (node) => node, HALF)],
  ["vertical stacks inside a 3-stack", inStack(3, (node, i) => column(i, [node]))],
  [
    "columns with a chart and a table in a 3-stack",
    inStack(3, (node, i) => column(i, [chartOf(i), node])),
  ],
] as const) {
  test(`print, ${name}: the column widths fit the table's real width`, async ({ page }) => {
    await page.setViewportSize({ width: PAGE_WIDTH, height: 1000 });
    await page.emulateMedia({ media: "print" });
    await openWide(page, { target: "print" }, doc);
    const table = block(page, "wide-table");
    await expectShrunkFigures(table);
    // Layout widths (offsetWidth), so that the zoom of a column with a chart does not enter.
    const frame = await table.evaluate((el) => (el as HTMLElement).offsetWidth);
    const { own, cells } = await table.locator("table[data-distill-table]").evaluate((el) => ({
      own: (el as HTMLElement).offsetWidth,
      cells: [...el.querySelectorAll("thead th")].map((c) => (c as HTMLElement).offsetWidth),
    }));
    expect(own).toBeLessThanOrEqual(frame + 1);
    // A column with a chart is laid out at the half width and zoomed: there the figure keeps its 120px column.
    if (name.includes("chart")) expect(cells.at(-1)).toBe(120);
    // Data columns keep the narrowest width the library gives one (48px), or an equal share of a smaller table.
    expect(Math.min(...cells)).toBeGreaterThanOrEqual(
      Math.min(Math.floor(own / cells.length), 48) - 1,
    );
  });
}

// Half a slide is wider than half an A4 page: (1168 + 16) / 2 - 16, less the card around the table.
const SLIDE_HALF_WIDTH = 542;
// A half of that half: (576 + 16) / 2 - 16, less the card.
const NESTED_WIDTH = 246;
// The 12 rows do not fit one slide.
const SLIDE_ROWS = [9, 3];

const slideTables = (page: Page) =>
  block(page, "wide-table").locator("table[data-distill-table]:visible");
const widthsOf = (table: Locator) =>
  table
    .locator("thead th")
    .evaluateAll((cells) => cells.map((c) => (c as HTMLElement).offsetWidth));

async function openSlides(page: Page, target: "print" | "screen", columns?: readonly string[]) {
  await page.setViewportSize({ width: PAGE_WIDTH, height: 1000 });
  await page.emulateMedia({ media: target });
  const doc = variant(columns ? { columns } : {}, HALF);
  await openWide(page, { mode: "slides", ...(target === "print" ? { target } : {}) }, doc);
}

/** Every slide has its rows with whole figures; the total table is on the last one and lines up. */
async function expectSlideParts(page: Page) {
  const tables = slideTables(page);
  await expect(tables).toHaveCount(SLIDE_ROWS.length);
  for (const [i, rows] of SLIDE_ROWS.entries()) {
    const own = tables.nth(i);
    await expect(own.locator("tbody tr")).toHaveCount(rows);
    await expect(figures(own)).toHaveCount(rows * 2);
    expect(await own.evaluate((t) => (t as HTMLElement).offsetWidth)).toBe(SLIDE_HALF_WIDTH);
    const fits = await own.evaluate((t) => {
      const slide = t.closest("[data-distill-slide]")!.getBoundingClientRect();
      const card = t.closest("[data-distill-block]")!.getBoundingClientRect();
      return card.bottom <= slide.bottom + 0.5 && card.right <= slide.right + 0.5;
    });
    expect(fits).toBe(true);
  }
  await expectShrunkFigures(block(page, "wide-table"));
  const total = block(page, "wide-table").locator("table:not([data-distill-table])");
  await expect(total).toHaveCount(1);
  const lefts = (cells: Locator) =>
    cells.evaluateAll((all) => all.map((c) => Math.round(c.getBoundingClientRect().left)));
  expect(await lefts(total.locator("tr > *"))).toEqual(
    await lefts(tables.last().locator("thead th")),
  );
}

test("half-width print (slides), 5 data columns: fixed sparkline widths on every slide and the total", async ({
  page,
}) => {
  const columns = ["name", "c1", "c2", "c3", "c4", "trend", "bars"];
  await openSlides(page, "print", columns);
  await expectSlideParts(page);
  const widths = await widthsOf(slideTables(page).first());
  expect(widths.slice(-2)).toEqual([120, 120]);
  expect(Math.min(...widths)).toBeGreaterThanOrEqual(48);
  expect(await widthsOf(slideTables(page).last())).toEqual(widths);
  // The slide on screen, and so the measured one, has the same columns.
  await openSlides(page, "screen", columns);
  await expect(slideTables(page)).toHaveCount(1);
  const shown = slideTables(page);
  await expect(shown.locator("tbody tr")).toHaveCount(SLIDE_ROWS[0]!);
  await expect(figures(shown)).toHaveCount(SLIDE_ROWS[0]! * 2);
  expect(await shown.evaluate((t) => (t as HTMLElement).offsetWidth)).toBe(SLIDE_HALF_WIDTH);
  expect(await widthsOf(shown)).toEqual(widths);
});

test("half-width print (slides), every column: figures shrink and data columns keep their share", async ({
  page,
}) => {
  await openSlides(page, "print");
  await expectSlideParts(page);
  const widths = await widthsOf(slideTables(page).first());
  expect(widths).toHaveLength(11);
  expect(Math.min(...widths)).toBeGreaterThan(SLIDE_HALF_WIDTH / widths.length - 1);
  expect(Math.max(...widths)).toBeLessThan(SLIDE_HALF_WIDTH / widths.length + 1);
});

test("the CSV of a slide table has the data columns and no sparkline column", async ({ page }) => {
  await openWide(page, { mode: "slides", csvExport: "1" });
  const button = block(page, "wide-table").getByRole("button", { name: /Export CSV/ });
  const file = await download(page, () => button.first().click());
  const header = file.bytes.toString("utf8").split("\r\n")[0];
  expect(header).toBe("\uFEFFName,C1,C2,C3,C4,C5,C6,C7,C8");
});

test("a slide table of sparklines only has no CSV button", async ({ page }) => {
  const doc = variant({ columns: ["trend", "bars"] });
  await openWide(page, { mode: "slides", csvExport: "1" }, doc);
  const table = block(page, "wide-table");
  await expect(figures(table).first()).toBeVisible();
  await expect(table.getByRole("button", { name: /Export CSV/ })).toHaveCount(0);
});

// A grid beside another block stays as it is while its row fits a slide: the table gets a share of a
// share. A row that does not fit is opened, and the table gets the width planned for it: half a slide,
// less the card around it.
for (const [name, rows, expected] of [
  ["its row fits", 8, NESTED_WIDTH],
  ["its row is opened", undefined, SLIDE_HALF_WIDTH],
] as const)
  test(`slides, a table in a nested grid, ${name}: screen and print use its real width`, async ({
    page,
  }) => {
    const doc = structuredClone(WIDE_DOC);
    if (rows !== undefined) doc.datasets.wide.rows.splice(rows);
    const table = doc.root.children[0]!;
    Object.assign(table.props, { columns: ["name", "c1", "c2", "c3", "c4", "trend", "bars"] });
    Object.assign(table, { layout: HALF });
    const inner = { id: "inner", type: "grid", layout: HALF, children: [table] };
    const beside = { ...chartOf(0), layout: HALF };
    Object.assign(doc.root, { children: [inner, beside] });
    const measured = [];
    for (const media of ["screen", "print"] as const) {
      await page.setViewportSize({ width: PAGE_WIDTH, height: 1000 });
      await page.emulateMedia({ media });
      await openWide(
        page,
        { mode: "slides", ...(media === "print" ? { target: "print" } : {}) },
        doc,
      );
      const own = slideTables(page).first();
      // Seven columns share 246px: the figures shrink (their end dot with them) but stay in their cells.
      const outside = await figures(own).evaluateAll((svgs) =>
        svgs.filter((svg) => {
          const box = svg.getBoundingClientRect();
          const cell = (svg.closest("td") as HTMLElement).getBoundingClientRect();
          return box.left < cell.left - 0.5 || box.right > cell.right + 0.5;
        }),
      );
      expect(outside, media).toEqual([]);
      const width = await own.evaluate((t) => (t as HTMLElement).offsetWidth);
      const columns = await widthsOf(own);
      expect(width, media).toBe(expected);
      // In the narrow table the figures shrink to a share; with room they keep their fixed width.
      if (rows === undefined) expect(columns.slice(-2), media).toEqual([120, 120]);
      else expect(Math.min(...columns), media).toBeGreaterThanOrEqual(Math.floor(width / 7) - 1);
      measured.push(columns);
    }
    expect(measured[0]).toEqual(measured[1]);
  });
