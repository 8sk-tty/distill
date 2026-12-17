// Keep-with-next in print, over the whole matrix (m3.md section 5, base.css `[data-ds-block-title]`).
//
// A section heading, a block's title and its description are kept with the first thing of the block below them: they
// are never the last content of a page, and a block that fits where it is is not pushed to the next page for them. The
// matrix is block kind (table, a one-row table, a one-row table with its detail expanded, chart, markdown with a
// small GFM table, KPI grid) x title (1 line, 3 lines) x
// description (none, 1 line, 4 lines, whitespace only) x context (a top-level section, a collapsible section, a
// nested heading h2 > h3). Every cell is ONE document: many instances of the case, each on a page of its own (the
// filler before it starts a page), after a filler of a different length, so the instance starts at a different height
// of its page: 8 to 28 filler lines (34px each) and 0 or 1 list lines (a half step). Each instance is then
// at some other distance from the page bottom, and a sweep of the page bottom costs one print, not 42.
//
// What is read from the PDF, per instance (every text of an instance carries a token, so its rows are found
// whatever the fonts wrap):
//   H<i>w<n> section heading   S<i>w<n> the nested h3   T<i>w<n> block title   D<i>w<n> description
//   U<i>...  the "unit" of the block that has to stay with them: a table's first row, a chart's x labels, a markdown's
//            table cell, a KPI grid's labels      Fill<i>... the filler before it
// (a) split / stranded: every row of the heading, title and description is on the page of the unit, and none of them
//     is the last row of a page.
// (b) pushed: the instance moved to the next page only if its group (heading to the unit, measured on the same
//     document from an instance that stayed) did not fit under the filler: the lowest unit of an instance that
//     stayed is the proof of how far down a group can end.
// Whitespace-only descriptions are absent: a whitespace description has the shape of no description (no description
// rows are printed and the card has no description paragraph), so its cells hold the same checks as the "none" cells.
//
// `KWN_CSS` (env, for a person): CSS added to the page before it is printed, to try a rule without a build, or to show
// that the checks can fail: with every keep rule switched off
// (`KWN_CSS='.ds-root :is([data-ds-block-title], h2, h3, h4, h5, h6, [data-ds-candidate-heading], [data-ds-card]) {
// break-after: auto !important; break-inside: auto !important }'`) every cell fails on the fixed tree: nothing is kept
// with anything, so no instance is moved and the "not vacuous" check (some instances are moved) fails first. The cells
// that the old px reserves left stranded or split are the ones that failed on the tree before the redesign (see the
// commit that adds this file). `KWN_PDF` (env): path to write the printed PDF of the cell to. Neither is set in CI.
import { expect, test, type Page } from "@playwright/test";
import { BOX, bodyRows } from "../fixtures/print-structure.ts";
import { parsePdf, type PdfPage, type PdfRow } from "../fixtures/pdf.ts";

const ROOT = "[data-distill-root]";
const DOC_PATH = "/__keep-doc.json";
const PDF_OPTIONS = { format: "A4", preferCSSPageSize: true, printBackground: true } as const;
/** Rounding of the PDF text positions: a group is "higher than one that stayed" only by more than this. */
const FIT_SLACK = 1;

test.use({ viewport: { width: 1000, height: 1200 } });

const KINDS = [
  "table",
  "one-row table",
  "one-row table, expanded detail",
  "chart",
  "markdown table",
  "kpi grid",
] as const;
const TITLES = { "1 line": 1, "3 lines": 3 } as const;
const DESCRIPTIONS = ["none", "1 line", "4 lines", "whitespace only"] as const;
const CONTEXTS = ["top-level", "collapsible", "nested"] as const;
type Kind = (typeof KINDS)[number];
type Context = (typeof CONTEXTS)[number];
type Description = (typeof DESCRIPTIONS)[number];

/**
 * Instances: filler lines 8..28 (a line is 34px; a page holds about 30), each with 0 or 1 list line. A group is 150px
 * (a table with a one line title) to about 520px (a chart with a long description) tall, so the range has to start
 * low for the tall ones to fit under the filler in some instances, and reach the page bottom for the short ones.
 */
const STEPS = Array.from({ length: 21 }, (_, i) => 8 + i).flatMap((lines) => [
  { lines, list: 0 },
  { lines, list: 1 },
]);

const words = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, n) => `${prefix}w${n + 1}`).join(" ");

const titleText = (i: number, lines: number) => words(`T${i}`, lines === 1 ? 3 : 36);
const describe = (i: number, description: Description) =>
  description === "none"
    ? undefined
    : description === "whitespace only"
      ? " "
      : words(`D${i}`, description === "1 line" ? 4 : 70);

function body(kind: Kind, i: number): { block: Record<string, unknown>; dataset?: unknown } {
  switch (kind) {
    case "table":
      return {
        block: { type: "table", dataset: `ds${i}` },
        dataset: {
          type: "inline",
          columns: [
            { key: "name", label: "Name", type: "string" },
            { key: "value", label: "Amount", type: "number" },
          ],
          rows: [
            { name: `U${i}row`, value: 1 },
            ...Array.from({ length: 5 }, (_, n) => ({ name: `V${i}row${n + 2}`, value: n + 2 })),
          ],
        },
      };
    // A header and ONE body row cannot split, so the title has to move with the whole table.
    case "one-row table":
      return {
        block: { type: "table", dataset: `ds${i}` },
        dataset: {
          type: "inline",
          columns: [
            { key: "name", label: "Name", type: "string" },
            { key: "value", label: "Amount", type: "number" },
          ],
          rows: [{ name: `U${i}row`, value: 1 }],
        },
      };
    // One row with `rowDetail.print: "expanded"`: the row and its detail are one `<tbody>` that cannot split.
    case "one-row table, expanded detail":
      return {
        block: {
          type: "table",
          dataset: `ds${i}`,
          props: {
            columns: ["name", "value"],
            rowDetail: { columns: ["note"], print: "expanded" },
          },
        },
        dataset: {
          type: "inline",
          columns: [
            { key: "name", label: "Name", type: "string" },
            { key: "value", label: "Amount", type: "number" },
            { key: "note", label: "Note", type: "string" },
          ],
          rows: [{ name: `U${i}row`, value: 1, note: `U${i}detail` }],
        },
      };
    case "chart":
      return {
        block: {
          type: "chart",
          dataset: `ds${i}`,
          props: { chartType: "bar", x: "cat", series: [{ field: "v" }] },
        },
        dataset: {
          type: "inline",
          columns: [
            { key: "cat", label: "Category", type: "string" },
            { key: "v", label: "Value", type: "number" },
          ],
          rows: ["a", "b", "c", "d"].map((c, n) => ({ cat: `U${i}${c}`, v: n + 1 })),
        },
      };
    case "markdown table":
      return {
        block: {
          type: "markdown",
          props: { content: `| Name | Amount |\n| --- | --- |\n| U${i}cell | 1 |` },
        },
      };
    case "kpi grid":
      return {
        block: {
          type: "kpi_grid",
          props: {
            items: ["a", "b", "c"].map((c, n) => ({
              label: `U${i}${c}`,
              value: n + 1,
              comparisons: [{ label: `U${i}${c}vs`, value: 0.1, kind: "relative" }],
            })),
          },
        },
      };
  }
}

interface Cell {
  kind: Kind;
  titleLines: number;
  description: Description;
  context: Context;
}

function buildDoc({ kind, titleLines, description, context }: Cell) {
  const children: unknown[] = [];
  const datasets: Record<string, unknown> = {};
  for (const [i, step] of STEPS.entries()) {
    const fill = Array.from({ length: step.lines }, (_, n) => `Fill${i}x line ${n + 1}.`).join(
      "\n\n",
    );
    const list = Array.from({ length: step.list }, (_, n) => `- Fill${i}x item ${n + 1}`).join(
      "\n",
    );
    children.push({
      id: `fill${i}`,
      type: "markdown",
      props: { content: list === "" ? fill : `${fill}\n\n${list}` },
      print: { breakBefore: true },
    });
    const made = body(kind, i);
    if (made.dataset !== undefined) datasets[`ds${i}`] = made.dataset;
    const desc = describe(i, description);
    const block = {
      id: `block${i}`,
      ...made.block,
      title: titleText(i, titleLines),
      ...(desc === undefined ? {} : { description: desc }),
    };
    const own = { print: { breakBefore: false } };
    const heading = words(`H${i}`, 2);
    children.push(
      context === "nested"
        ? {
            id: `chapter${i}`,
            type: "section",
            title: heading,
            children: [
              {
                id: `inner${i}`,
                type: "section",
                title: words(`S${i}`, 2),
                children: [block],
              },
            ],
            ...own,
          }
        : {
            id: `chapter${i}`,
            type: "section",
            title: heading,
            children: [block],
            ...(context === "collapsible" ? { props: { collapsible: true } } : {}),
            ...own,
          },
    );
  }
  return {
    version: "1",
    meta: { title: "Keep with next", locale: "en-US", currency: "USD", timezone: "Asia/Tokyo" },
    datasets,
    root: { id: "root", type: "grid", children },
  };
}

async function printCell(page: Page, doc: unknown): Promise<PdfPage[]> {
  await page.unroute(`**${DOC_PATH}`);
  await page.route(`**${DOC_PATH}`, (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify(doc) }),
  );
  await page.goto(
    `/e2e.html?${new URLSearchParams({ docUrl: DOC_PATH, mode: "report", target: "print" })}`,
  );
  const root = page.locator(ROOT);
  await expect(root).toHaveAttribute("data-distill-ready", "true", { timeout: 60_000 });
  await expect(root).toHaveAttribute("data-distill-errors", "0");
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  if (process.env.KWN_CSS) await page.addStyleTag({ content: process.env.KWN_CSS });
  const buf = await page.pdf(PDF_OPTIONS);
  if (process.env.KWN_PDF) (await import("node:fs")).writeFileSync(process.env.KWN_PDF, buf);
  return parsePdf(buf);
}

interface Found {
  page: number;
  row: PdfRow;
}

/** Every body row whose text has the token, with its page (the margin footer is not a body row). */
function rowsWith(pages: readonly PdfPage[], pattern: RegExp): Found[] {
  return pages.flatMap((p, index) =>
    bodyRows(p, true)
      .filter((r) => pattern.test(r.text))
      .map((row) => ({ page: index, row })),
  );
}

const HEADER_TOKEN = /\b[HSTD]\d+w\d+/;

interface Instance {
  i: number;
  /** Page of the filler's last row. */
  fillPage: number;
  fillLast: number;
  /** Page and baseline of the group's first row (the heading), and of the unit's last row. */
  headPage: number;
  headTop: number;
  unitPage: number;
  unitBottom: number;
  /** Pages of every row of the heading, title and description, and of the first unit row. */
  headerPages: number[];
  titleRows: number;
  descriptionRows: number;
}

function read(pages: readonly PdfPage[], i: number): Instance {
  const fill = rowsWith(pages, new RegExp(`Fill${i}x`));
  const heading = rowsWith(pages, new RegExp(`\\b[HS]${i}w\\d+`));
  const title = rowsWith(pages, new RegExp(`\\bT${i}w\\d+`));
  const description = rowsWith(pages, new RegExp(`\\bD${i}w\\d+`));
  // `(?![0-9])`: the unit tokens (U1row, U1a ...) have no closing delimiter, so without it U1 would also match
  // U10row, U12a ... of later instances, and the unit's page and bottom would come from another instance.
  const unit = rowsWith(pages, new RegExp(`\\bU${i}(?![0-9])`));
  expect(fill.length, `filler ${i} is printed`).toBeGreaterThan(0);
  expect(heading.length, `heading ${i} is printed`).toBeGreaterThan(0);
  expect(unit.length, `unit ${i} is printed`).toBeGreaterThan(0);
  const lastFill = fill.at(-1)!;
  const firstHead = heading[0]!;
  const lastUnit = unit.at(-1)!;
  return {
    i,
    fillPage: lastFill.page,
    fillLast: lastFill.row.top,
    headPage: firstHead.page,
    headTop: firstHead.row.top,
    unitPage: lastUnit.page,
    unitBottom: lastUnit.row.top,
    headerPages: [...heading, ...title, ...description, unit[0]!].map((f) => f.page),
    titleRows: title.length,
    descriptionRows: description.length,
  };
}

function matrixCell(cell: Cell) {
  const name = `${cell.kind} | title ${cell.titleLines === 1 ? "1 line" : "3 lines"} | description ${cell.description} | ${cell.context}`;
  test(name, async ({ page }) => {
    test.setTimeout(300_000);
    const pages = await printCell(page, buildDoc(cell));
    const instances = STEPS.map((_, i) => read(pages, i));
    const problems: string[] = [];

    // The cell is what it says: the title wraps to the lines asked for, the description likewise.
    const shape = instances.find((x) => x.headPage === x.fillPage + 1) ?? instances[0]!;
    if (cell.titleLines >= 3) expect(shape.titleRows, "title rows").toBeGreaterThanOrEqual(3);
    else expect(shape.titleRows, "title rows").toBe(1);
    if (cell.description === "4 lines")
      expect(shape.descriptionRows, "description rows").toBeGreaterThanOrEqual(4);
    else if (cell.description === "1 line") expect(shape.descriptionRows).toBe(1);
    else expect(shape.descriptionRows, "no description rows").toBe(0);

    // (a) stranded or split: the whole group is on one page, and no page ends on it.
    for (const x of instances)
      if (new Set(x.headerPages).size > 1)
        problems.push(
          `#${x.i} (filler ${STEPS[x.i]!.lines}+${STEPS[x.i]!.list}): split over pages ${[...new Set(x.headerPages)].join(",")}`,
        );
    for (const [pageIndex, p] of pages.entries()) {
      const last = bodyRows(p, true).at(-1);
      if (last !== undefined && HEADER_TOKEN.test(last.text))
        problems.push(`page ${pageIndex} ends with "${last.text.slice(0, 40)}"`);
    }

    // (b) pushed although it fit. No page geometry is assumed: the lowest unit that STAYED on its page is proof of
    // how far down a group can end (the card's padding below the last row, the descender and the page margin are all
    // in that measurement). An instance that was pushed although its unit would have ended higher than that is a
    // group that moved without need. The group's own height comes from the page it was moved to.
    const stayed = instances.filter((x) => x.headPage === x.fillPage);
    const pushed = instances.filter((x) => x.headPage > x.fillPage);
    expect(stayed.length, "instances that stay on the filler's page").toBeGreaterThan(0);
    // Only instances whose unit is on the page of the filler count: one that split over two pages measures nothing.
    const whole = stayed.filter((x) => x.unitPage === x.fillPage);
    const lowestStayed = Math.max(...whole.map((x) => x.unitBottom));
    for (const x of pushed) {
      // The gap from the filler to the heading depends on whether the filler ends in a list (the list item has its
      // own margin): it is taken from an instance that stayed and ends in the same way. The height of the group is
      // the instance's own, measured on the page it was moved to: a title or a description wraps to more rows when
      // the tokens have two digits, so the height of another instance is not its height.
      const ref = whole.find((y) => STEPS[y.i]!.list === STEPS[x.i]!.list);
      if (ref === undefined || x.unitPage !== x.headPage) continue;
      const unitBottom = x.fillLast + (ref.headTop - ref.fillLast) + (x.unitBottom - x.headTop);
      if (unitBottom + FIT_SLACK < lowestStayed)
        problems.push(
          `#${x.i} (filler ${STEPS[x.i]!.lines}+${STEPS[x.i]!.list}): moved to the next page but fits, its unit would end at ${unitBottom.toFixed(0)} and one that stayed ends at ${lowestStayed.toFixed(0)}`,
        );
    }
    // Not vacuous: some instances are moved and some are not.
    expect(pushed.length, "instances moved to the next page").toBeGreaterThan(1);
    expect(stayed.length, "instances that fit").toBeGreaterThan(1);
    expect(problems, `${pushed.length} moved, ${stayed.length} stayed`).toEqual([]);
  });
}

test.describe("keep with next, the whole matrix", () => {
  for (const kind of KINDS)
    for (const titleLines of Object.values(TITLES))
      for (const description of DESCRIPTIONS)
        for (const context of CONTEXTS) matrixCell({ kind, titleLines, description, context });
});

// ---------------------------------------------------------------------------------------------------------------
// A section heading over a grid that PAIRS half-width cells
// ---------------------------------------------------------------------------------------------------------------
//
// A section's blocks are one grid. When every cell is full width the print CSS makes it a flex column (the keep rules
// hold there); when two half-width cells are paired it stays `display: grid`, which fragments differently in
// Chromium. The matrix above has no such grid, so these cells put one under the heading:
//   A  h2, two half-width charts (side by side), then a note in the grid
//   B  h2, two half-width charts, a titled full-width table (title 1 line), a note in the grid
//   C  as B, the table's title is 3 lines and it has a 4 line description
// each in a top-level and in a collapsible section, after a filler of 6 to 30 lines (a half step: a list line), so
// that the heading, the pair and the table's title each land near the page bottom somewhere in the sweep.
//
// Per instance (tokens: H heading, CL / CR the chart titles, UL / UR their x labels, T / D the table's title and
// description, U / V its rows, ZI the note in the grid, ZO the note after the section):
//   stranded  no heading or title row (H, CL, CR, T, D) is the last row of a page
//   together  the heading and both chart titles are on one page, the pair on one baseline; the table's title,
//             description and first row are on one page
//   lost      the heading, both chart titles, the table's first and last row and both notes are printed once
// The number of instances whose heading moved to the next page is reported, not asserted beyond "some do and some
// do not". `KWN_DEBUG=1` prints the numbers per cell.
const GRID_KINDS = [
  "A: h2 + pair",
  "B: h2 + pair + table",
  "C: h2 + pair + table, long header",
] as const;
type GridKind = (typeof GRID_KINDS)[number];
const GRID_CONTEXTS = ["top-level", "collapsible"] as const;
type GridContext = (typeof GRID_CONTEXTS)[number];

const GRID_STEPS = Array.from({ length: 25 }, (_, i) => 6 + i).flatMap((lines) => [
  { lines, list: 0 },
  { lines, list: 1 },
]);

const halfChart = (id: string, i: number, side: "L" | "R") => ({
  id,
  type: "chart",
  dataset: `ds${side}${i}`,
  title: words(`C${side}${i}`, 2),
  layout: { colSpan: 6 },
  props: { chartType: "bar", x: "cat", series: [{ field: "v" }] },
});

const chartData = (i: number, side: "L" | "R") => ({
  type: "inline",
  columns: [
    { key: "cat", label: "Category", type: "string" },
    { key: "v", label: "Value", type: "number" },
  ],
  rows: ["a", "b", "c", "d"].map((c, n) => ({ cat: `U${side}${i}${c}`, v: n + 1 })),
});

function buildGridDoc(kind: GridKind, context: GridContext) {
  const children: unknown[] = [];
  const datasets: Record<string, unknown> = {};
  for (const [i, step] of GRID_STEPS.entries()) {
    const fill = Array.from({ length: step.lines }, (_, n) => `Fill${i}x line ${n + 1}.`).join(
      "\n\n",
    );
    const list = Array.from({ length: step.list }, (_, n) => `- Fill${i}x item ${n + 1}`).join(
      "\n",
    );
    children.push({
      id: `fill${i}`,
      type: "markdown",
      props: { content: list === "" ? fill : `${fill}\n\n${list}` },
      print: { breakBefore: true },
    });
    datasets[`dsL${i}`] = chartData(i, "L");
    datasets[`dsR${i}`] = chartData(i, "R");
    const inner: unknown[] = [halfChart(`left${i}`, i, "L"), halfChart(`right${i}`, i, "R")];
    if (kind !== "A: h2 + pair") {
      const long = kind === "C: h2 + pair + table, long header";
      datasets[`dsT${i}`] = {
        type: "inline",
        columns: [
          { key: "name", label: "Name", type: "string" },
          { key: "value", label: "Amount", type: "number" },
        ],
        rows: [
          { name: `U${i}row`, value: 1 },
          ...Array.from({ length: 5 }, (_, n) => ({ name: `V${i}row${n + 2}`, value: n + 2 })),
        ],
      };
      inner.push({
        id: `table${i}`,
        type: "table",
        dataset: `dsT${i}`,
        title: titleText(i, long ? 3 : 1),
        ...(long ? { description: describe(i, "4 lines") } : {}),
      });
    }
    inner.push({ id: `zin${i}`, type: "markdown", props: { content: `ZI${i}end` } });
    children.push({
      id: `chapter${i}`,
      type: "section",
      title: words(`H${i}`, 2),
      children: inner,
      ...(context === "collapsible" ? { props: { collapsible: true } } : {}),
      print: { breakBefore: false },
    });
    children.push({
      id: `zout${i}`,
      type: "markdown",
      props: { content: `ZO${i}end` },
      print: { breakBefore: false },
    });
  }
  return {
    version: "1",
    meta: {
      title: "Keep with next, paired grid",
      locale: "en-US",
      currency: "USD",
      timezone: "Asia/Tokyo",
    },
    datasets,
    root: { id: "root", type: "grid", children },
  };
}

const GRID_HEADER_TOKEN = /(?:H|CL|CR|T|D)\d+w\d+/;

function gridCell(kind: GridKind, context: GridContext) {
  const withTable = kind !== "A: h2 + pair";
  test(`${kind} | ${context}`, async ({ page }) => {
    test.setTimeout(300_000);
    const pages = await printCell(page, buildGridDoc(kind, context));
    const problems: string[] = [];
    const once = (at: string, pattern: RegExp, what: string) => {
      const found = rowsWith(pages, pattern);
      if (found.length !== 1) problems.push(`${at}: ${what} is printed in ${found.length} rows`);
      return found;
    };

    let moved = 0;
    let stayed = 0;
    let tableNearBottom = 0;
    for (const [i, step] of GRID_STEPS.entries()) {
      const at = `#${i} (filler ${step.lines}+${step.list})`;
      const fill = rowsWith(pages, new RegExp(`Fill${i}x`)).at(-1);
      const head = once(at, new RegExp(`\\bH${i}w1`), "the heading");
      if (fill === undefined || head[0] === undefined) {
        problems.push(`${at}: the filler or the heading is not printed`);
        continue;
      }
      const left = once(at, new RegExp(`CL${i}w1`), "the left chart's title");
      const right = once(at, new RegExp(`CR${i}w1`), "the right chart's title");
      once(at, new RegExp(`ZI${i}end`), "the note in the grid");
      once(at, new RegExp(`ZO${i}end`), "the note after the section");
      for (const side of ["L", "R"])
        if (rowsWith(pages, new RegExp(`U${side}${i}[a-d]`)).length === 0)
          problems.push(`${at}: the ${side} chart has no x label`);

      // Together: the heading and the pair's titles on one page, the pair on one baseline.
      if (left[0] !== undefined && right[0] !== undefined) {
        if (
          left[0].page !== right[0].page ||
          Math.abs(left[0].row.top - right[0].row.top) > FIT_SLACK
        )
          problems.push(`${at}: the pair is split (pages ${left[0].page} and ${right[0].page})`);
        if (head[0].page !== left[0].page)
          problems.push(
            `${at}: the heading is on page ${head[0].page}, the pair's titles on ${left[0].page}`,
          );
      }
      if (head[0].page > fill.page) moved++;
      else stayed++;

      if (withTable) {
        const titles = rowsWith(pages, new RegExp(`\\bT${i}w\\d+`));
        const descriptions = rowsWith(pages, new RegExp(`\\bD${i}w\\d+`));
        const first = once(at, new RegExp(`\\bU${i}row`), "the table's first row");
        once(at, new RegExp(`\\bV${i}row6`), "the table's last row");
        const group = [...titles, ...descriptions, ...first];
        if (titles.length === 0) problems.push(`${at}: the table's title is not printed`);
        else if (new Set(group.map((f) => f.page)).size > 1)
          problems.push(
            `${at}: the table is cut from its title: pages ${[...new Set(group.map((f) => f.page))].join(",")}`,
          );
        if (titles[0] !== undefined && titles[0].row.top > BOX.bottom - 200) tableNearBottom++;
      }
    }

    // No heading or title is the last row of a page.
    for (const [pageIndex, p] of pages.entries()) {
      const last = bodyRows(p, true).at(-1);
      if (last !== undefined && GRID_HEADER_TOKEN.test(last.text))
        problems.push(`page ${pageIndex} ends with "${last.text.slice(0, 40)}"`);
    }

    if (process.env.KWN_DEBUG)
      console.log(
        `[grid ${kind} | ${context}] ${pages.length} pages, heading moved ${moved}, stayed ${stayed}, table title in the last 200px ${tableNearBottom}, problems ${problems.length}\n${problems.slice(0, 12).join("\n")}`,
      );
    // Not vacuous: the sweep both moves the heading and leaves it.
    expect(moved, "instances whose heading moved to the next page").toBeGreaterThan(0);
    expect(stayed, "instances whose heading stayed").toBeGreaterThan(0);
    expect(problems, `${moved} moved, ${stayed} stayed`).toEqual([]);
  });
}

test.describe("keep with next, a heading over a grid that pairs half-width cells", () => {
  for (const kind of GRID_KINDS) for (const context of GRID_CONTEXTS) gridCell(kind, context);
});
