// Cover, page numbers and page breaks (ADR 0002 section D), observed in real Chromium PDFs.
//
// A document without `report` must print the text it printed before the cover, the page numbers and the
// section breaks existed. Two references hold that text, both compared with all whitespace removed (where a
// line wraps depends on the fonts):
//
// - pages.monthly-report.base.nocharts.txt: only the text outside the chart regions (the chart plots are
//   hidden before printing). Compared on every run, CI included. Which tick labels a chart prints, and the
//   order they are extracted in, depends on the fonts of the machine, and that was the whole difference
//   between Linux CI and macOS. Hiding the plots is used instead of a regex because tick labels look like
//   the amounts and dates of the document.
// - pages.monthly-report.base.txt: the whole text, tick labels included. Compared ONLY with
//   E2E_DARWIN_TEXT=1, and it only passes on macOS (darwin). Without the flag that test shows as skipped.
//
// To regenerate the first one: run the E2E_DARWIN_TEXT=1 test and see it pass (so the text still is the
// base branch's), then temporarily end the always-on test with
//   writeFileSync(
//     new URL("./pages.monthly-report.base.nocharts.txt", import.meta.url),
//     `${(await printWithoutCharts(page)).map((p) => p.text).join("\n\f\n")}\n`,
//   );
//
// pages.monthly-report.base.txt is the PDF text of samples/clean/monthly-report.json as printed by the
// BASE branch `feat/report-controls-contracts` (commit 571fc6f, before the cover, the page numbers and
// the section breaks existed). The sample, the e2e page and ../fixtures/pdf.ts were identical on both
// branches. It was extracted on macOS with these steps, from the root of a worktree of this branch:
//
//   1. git worktree add --detach ../tmp-layout-base feat/report-controls-contracts
//   2. cd ../tmp-layout-base && pnpm install --frozen-lockfile --prefer-offline
//   3. Save this as ../tmp-layout-base/e2e/tests/zz-extract.spec.ts:
//
//        import { writeFileSync } from "node:fs";
//        import { expect, test } from "@playwright/test";
//        import { parsePdf } from "../fixtures/pdf.ts";
//        import { e2eUrl } from "../fixtures/samples.ts";
//        test.use({ viewport: { width: 1000, height: 1200 } });
//        test("extract", async ({ page }) => {
//          await page.goto(e2eUrl("clean/monthly-report", { mode: "report", target: "print" }));
//          const root = page.locator("[data-distill-root]");
//          await expect(root).toHaveAttribute("data-distill-ready", "true", { timeout: 20_000 });
//          await expect(root).toHaveAttribute("data-distill-errors", "0");
//          await page.evaluate(async () => {
//            await document.fonts.ready;
//          });
//          const pages = parsePdf(
//            await page.pdf({ format: "A4", preferCSSPageSize: true, printBackground: true }),
//          );
//          writeFileSync(process.env.EXTRACT_OUT!, `${pages.map((p) => p.text).join("\n\f\n")}\n`);
//        });
//
//   4. In ../tmp-layout-base:
//        EXTRACT_OUT=/absolute/path/base.txt pnpm --filter distill-e2e exec playwright test tests/zz-extract
//   5. Copy base.txt to e2e/tests/pages.monthly-report.base.txt, delete zz-extract.spec.ts, and run
//      `git worktree remove ../tmp-layout-base`.
//
// Headings are found by their title, never by their section number.
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { occurrences, PAGE_STRIDE, parsePdf, type PdfPage } from "../fixtures/pdf.ts";
import { e2eUrl } from "../fixtures/samples.ts";

const ROOT = "[data-distill-root]";
const DOC_PATH = "/__pages-doc.json";
const PDF_OPTIONS = { format: "A4", preferCSSPageSize: true, printBackground: true } as const;
const PAGE_NUMBER = /\d+ \/ \d+/g;

test.use({ viewport: { width: 1000, height: 1200 } });

// ---------------------------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------------------------

async function expectReady(page: Page): Promise<void> {
  const root = page.locator(ROOT);
  await expect(root).toHaveAttribute("data-distill-ready", "true", { timeout: 20_000 });
  await expect(root).toHaveAttribute("data-distill-errors", "0");
}

async function openDoc(page: Page, doc: unknown, params: Record<string, string>): Promise<void> {
  await page.unroute(`**${DOC_PATH}`);
  await page.route(`**${DOC_PATH}`, (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify(doc) }),
  );
  await page.goto(`/e2e.html?${new URLSearchParams({ docUrl: DOC_PATH, ...params })}`);
  await expectReady(page);
}

async function pdf(page: Page): Promise<PdfPage[]> {
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  return parsePdf(await page.pdf(PDF_OPTIONS));
}

/** `target="print"` of a sample in report mode. */
async function printSample(page: Page, name: string): Promise<PdfPage[]> {
  await page.goto(e2eUrl(`clean/${name}`, { mode: "report", target: "print" }));
  await expectReady(page);
  return pdf(page);
}

/** The open page, printed with the inside of every chart left blank. The layout does not change. */
async function printWithoutCharts(page: Page): Promise<PdfPage[]> {
  await page.addStyleTag({
    content:
      "[data-distill-chart-plot], [data-distill-chart-plot] * { visibility: hidden !important; }",
  });
  return pdf(page);
}

/** All the text of a PDF without whitespace, which depends on where lines and pages end. */
const squeeze = (text: string) => text.replace(/\s+/g, "");
const squeezedText = (pages: PdfPage[]) => squeeze(pages.map((p) => p.text).join("\n"));
const squeezedFile = (name: string) =>
  squeeze(readFileSync(new URL(name, import.meta.url), "utf8"));

/** `target="print"` of an inline document. */
async function printDoc(page: Page, doc: unknown): Promise<PdfPage[]> {
  await openDoc(page, doc, { mode: "report", target: "print" });
  return pdf(page);
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Every line that is exactly `title`, with or without a section number in front. */
function headingLines(pages: PdfPage[], title: string, numbered?: boolean) {
  const number = "\\d+(?:\\.\\d+)* ";
  const prefix = numbered === undefined ? `(?:${number})?` : numbered ? number : "";
  const pattern = new RegExp(`^${prefix}${escapeRegExp(title)}$`);
  return pages.flatMap((p, index) =>
    p.lines.filter((l) => pattern.test(l.text.trim())).map((l) => ({ page: index, y: l.y })),
  );
}

/** Page index of the one heading `title`. */
function headingPage(pages: PdfPage[], title: string): number {
  const found = headingLines(pages, title);
  expect(found, `lines that are the heading "${title}"`).toHaveLength(1);
  return found[0]!.page;
}

/** Page index of the first line that contains `text`. */
function firstPage(pages: PdfPage[], text: string): number {
  const found = occurrences(pages, text);
  expect(found.length, `"${text}" is printed`).toBeGreaterThan(0);
  return found[0]!;
}

const pageNumbersOf = (p: PdfPage): string[] => p.text.match(PAGE_NUMBER) ?? [];

const doc = (children: unknown[], datasets: Record<string, unknown> = {}) => ({
  version: "1",
  meta: { title: "Page break checks", locale: "en-US", currency: "USD", timezone: "Asia/Tokyo" },
  datasets,
  root: { id: "root", type: "grid", children },
});

const note = (id: string, content: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: "markdown",
  props: { content },
  ...extra,
});

const section = (
  id: string,
  title: string,
  children: unknown[] = [note(`${id}-note`, `Text of ${id}.`)],
  extra: Record<string, unknown> = {},
) => ({ id, type: "section", title, children, ...extra });

/** `count` one-line paragraphs, to push what follows down the page. */
const filler = (count: number) =>
  note("filler", Array.from({ length: count }, (_, i) => `Filler line ${i + 1}.`).join("\n\n"));

// ---------------------------------------------------------------------------------------------------------------
// Default section breaks
// ---------------------------------------------------------------------------------------------------------------

const sectionsDoc = (charlie: Record<string, unknown>) =>
  doc([
    section("alpha", "Alpha section"),
    section("bravo", "Bravo section", [
      note("bravo-note", "Text of bravo."),
      section("bravo-child", "Bravo child"),
      section("bravo-second", "Bravo second child"),
    ]),
    section("charlie", "Charlie section", undefined, charlie),
    {
      id: "row",
      type: "stack",
      props: { direction: "horizontal" },
      children: [section("delta", "Delta section")],
    },
    section("echo", "Echo half", undefined, { layout: { colSpan: 6 } }),
    section("foxtrot", "Foxtrot section"),
    { id: "wrap", type: "grid", children: [section("golf", "Golf section")] },
    {
      id: "column",
      type: "stack",
      props: { direction: "vertical" },
      children: [section("hotel", "Hotel section")],
    },
  ]);

const SECTION_TITLES = [
  "Alpha section",
  "Bravo section",
  "Bravo child",
  "Bravo second child",
  "Charlie section",
  "Delta section",
  "Echo half",
  "Foxtrot section",
  "Golf section",
  "Hotel section",
];

const sectionPages = (pages: PdfPage[]) =>
  Object.fromEntries(SECTION_TITLES.map((title) => [title, headingPage(pages, title)]));

test.describe("default section breaks", () => {
  test("the 2nd and later full-width top-level sections start a page", async ({ page }) => {
    const pages = await printDoc(page, sectionsDoc({ print: { breakBefore: false } }));
    expect(sectionPages(pages)).toEqual({
      "Alpha section": 0,
      "Bravo section": 1,
      // Inside another section: not top-level.
      "Bravo child": 1,
      "Bravo second child": 1,
      // print.breakBefore: false.
      "Charlie section": 1,
      // Inside a horizontal stack: not top-level.
      "Delta section": 1,
      // Half width.
      "Echo half": 1,
      "Foxtrot section": 2,
      // A grid and a vertical stack keep their sections top-level.
      "Golf section": 3,
      "Hotel section": 4,
    });
    expect(pages).toHaveLength(5);
  });

  test("without print.breakBefore: false the same section starts a page", async ({ page }) => {
    const pages = await printDoc(page, sectionsDoc({}));
    expect(headingPage(pages, "Bravo section")).toBe(1);
    expect(headingPage(pages, "Charlie section")).toBe(2);
  });

  test("nested-layout: the second top-level section opens a new page", async ({ page }) => {
    const pages = await printSample(page, "nested-layout");
    expect(headingPage(pages, "Performance review")).toBe(0);
    const appendix = headingPage(pages, "Appendix");
    expect(appendix).toBeGreaterThan(0);
    expect(pages[appendix]!.lines[0]!.text).toContain("Appendix");
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Cover and page numbers
// ---------------------------------------------------------------------------------------------------------------

test.describe("cover and page numbers", () => {
  test("report-cover: page 1 is the cover, every later page says n / N", async ({ page }) => {
    const pages = await printSample(page, "report-cover");
    expect(pages.length).toBeGreaterThanOrEqual(3);

    const cover = pages[0]!.text;
    for (const text of [
      "Quarterly business report",
      "Period",
      "Jul 1",
      "Sep 30, 2026",
      "Finance Team",
      "Internal use only",
    ]) {
      expect(cover, `the cover says "${text}"`).toContain(text);
    }
    expect(pageNumbersOf(pages[0]!), "no number on the cover").toEqual([]);
    expect(headingLines(pages, "Summary").map((l) => l.page)).toEqual([1]);

    for (let i = 1; i < pages.length; i++) {
      expect(pageNumbersOf(pages[i]!), `page ${i + 1}`).toEqual([`${i + 1} / ${pages.length}`]);
    }
  });

  test("Ctrl+P from the screen view prints no cover and no page numbers", async ({ page }) => {
    await page.goto(e2eUrl("clean/report-cover", { mode: "report" }));
    await expectReady(page);
    // `page.pdf()` prints with print media and fires beforeprint, without the print button.
    const pages = await pdf(page);
    expect(headingPage(pages, "Summary"), "the content starts on page 1").toBe(0);
    expect(occurrences(pages, "Classification")).toEqual([]);
    expect(pages.flatMap(pageNumbersOf)).toEqual([]);
  });

  test("without `report`, the printed text outside charts is the base branch's", async ({
    page,
  }) => {
    const pages = await printSample(page, "monthly-report");
    await expect(page.locator("[data-distill-cover]")).toHaveCount(0);
    expect(pages.flatMap(pageNumbersOf)).toEqual([]);

    // Y-axis tick labels: printed normally, gone once the charts are blank. Which ones exist depends on
    // the fonts, so they are read from the page. Those the document also says outside charts prove nothing.
    const reference = squeezedFile("./pages.monthly-report.base.nocharts.txt");
    const ticks = (
      await page
        .locator("[data-distill-chart-plot] .recharts-yAxis-tick-labels text")
        .allTextContents()
    )
      .map(squeeze)
      .filter((tick) => tick !== "" && !reference.includes(tick));
    const full = squeezedText(pages);
    expect(
      ticks.filter((tick) => full.includes(tick)),
      `printed tick labels among ${ticks.join(" ")}`,
    ).not.toEqual([]);
    const text = squeezedText(await printWithoutCharts(page));
    for (const tick of ticks) expect(text).not.toContain(tick);
    expect(text).toBe(reference);
  });

  test("without `report`, the whole printed text is the base branch's (darwin)", async ({
    page,
  }) => {
    test.skip(
      process.env.E2E_DARWIN_TEXT !== "1",
      "chart tick labels depend on fonts: set E2E_DARWIN_TEXT=1 on macOS",
    );
    const pages = await printSample(page, "monthly-report");
    expect(squeezedText(pages)).toBe(squeezedFile("./pages.monthly-report.base.txt"));
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Page breaks
// ---------------------------------------------------------------------------------------------------------------

const BREAKS = doc([
  note("first", "Before the break."),
  { id: "forced", type: "page_break" },
  note("second", "After the break."),
  note("third", "Forced to a new page.", { print: { breakBefore: true } }),
]);

test.describe("page breaks", () => {
  test("page_break and print.breakBefore: true start a new page", async ({ page }) => {
    const pages = await printDoc(page, BREAKS);
    expect(pages).toHaveLength(3);
    expect(firstPage(pages, "Before the break.")).toBe(0);
    expect(firstPage(pages, "After the break.")).toBe(1);
    expect(firstPage(pages, "Forced to a new page.")).toBe(2);
  });

  test("a dashboard shows nothing for page_break", async ({ page }) => {
    const separator = page.getByRole("separator", { name: "Page break" });

    // The control: a report on screen marks the break.
    await openDoc(page, BREAKS, { mode: "report" });
    await expect(separator).toHaveCount(1);

    await openDoc(page, BREAKS, { mode: "dashboard" });
    await expect(page.locator('[data-distill-block="first"]')).toBeVisible();
    await expect(page.locator('[data-distill-block="forced"]')).toHaveCount(0);
    await expect(separator).toHaveCount(0);
  });

  test("the text of a keepTogether block stays on one page", async ({ page }) => {
    test.slow();
    const KEPT = Array.from({ length: 8 }, (_, i) => `Kept paragraph ${i + 1}.`);
    const pagesOfKept = async (fill: number, print?: { keepTogether: boolean }) => {
      const pages = await printDoc(
        page,
        doc([filler(fill), note("kept", KEPT.join("\n\n"), print ? { print } : {})]),
      );
      return KEPT.map((text) => firstPage(pages, text));
    };

    let splitWithout = 0;
    let movedWith = 0;
    for (let fill = 14; fill <= 34; fill += 2) {
      const kept = await pagesOfKept(fill, { keepTogether: true });
      expect(new Set(kept).size, `one page after ${fill} filler lines: ${kept}`).toBe(1);
      if (kept[0]! > 0) movedWith++;
      if (new Set(await pagesOfKept(fill)).size > 1) splitWithout++;
    }
    // Not vacuous: the same positions split the block without the option.
    expect(splitWithout, "positions that split the block without keepTogether").toBeGreaterThan(0);
    expect(movedWith).toBeGreaterThan(0);
  });

  test("section-print-long: several pages, none blank, no heading left at a page bottom", async ({
    page,
  }) => {
    const pages = await printSample(page, "section-print-long");
    expect(pages.length).toBeGreaterThanOrEqual(3);
    pages.forEach((p, i) => expect(p.lines.length, `page ${i + 1} has text`).toBeGreaterThan(0));

    const titles = await page
      .locator("section[data-ds-section-level] > :is(h2, h3, h4, h5, h6)")
      .evaluateAll((all) =>
        all.map((h) => {
          const text = h.textContent!.trim();
          const title = text.replace(/^\d+(\.\d+)* +/, "");
          return { title, numbered: title !== text };
        }),
      );
    expect(titles.length).toBeGreaterThanOrEqual(6);
    const headings = titles.map(({ title, numbered }) => {
      // A table column may share a title, so a numbered heading is matched with some number in front.
      const found = headingLines(pages, title, numbered);
      expect(found, `lines that are the heading "${title}"`).toHaveLength(1);
      return { title, ...found[0]! };
    });
    for (const heading of headings) {
      const below = pages[heading.page]!.lines.filter(
        (l) =>
          l.y > heading.y + 1 &&
          l.y <= PAGE_STRIDE &&
          !headings.some((h) => h.page === heading.page && Math.abs(h.y - l.y) < 1),
      );
      expect(below.length, `text under "${heading.title}" on its page`).toBeGreaterThan(0);
    }
  });

  test('switch printAs "all": a candidate heading is on the page of the table under it', async ({
    page,
  }) => {
    test.slow();
    const table = (id: string, header: string) => ({
      type: "inline",
      columns: [
        { key: "name", label: header, type: "string" },
        { key: "value", label: "Amount", type: "number" },
      ],
      rows: Array.from({ length: 4 }, (_, i) => ({ name: `${id} row ${i + 1}`, value: i + 1 })),
    });
    // The tables have no title, so each candidate heading shows the id of its table.
    const CANDIDATES = [
      { id: "optimistic-case", header: "Optimistic month" },
      { id: "cautious-case", header: "Cautious month" },
    ];
    const switchDoc = (fill: number) =>
      doc(
        [
          filler(fill),
          {
            id: "scenario",
            type: "switch",
            props: { control: "tabs", label: "Scenario", printAs: "all" },
            children: CANDIDATES.map((c) => ({ id: c.id, type: "table", dataset: c.id })),
          },
        ],
        Object.fromEntries(CANDIDATES.map((c) => [c.id, table(c.id, c.header)])),
      );

    const firstHeadingPages: number[] = [];
    // About one text line per step across the bottom of page 1.
    for (let fill = 18; fill <= 34; fill++) {
      const pages = await printDoc(page, switchDoc(fill));
      for (const candidate of CANDIDATES) {
        const heading = headingPage(pages, candidate.id);
        const header = pages.findIndex((p) =>
          p.text.toLowerCase().includes(candidate.header.toLowerCase()),
        );
        expect(header, `${candidate.id} after ${fill} filler lines`).toBe(heading);
      }
      firstHeadingPages.push(headingPage(pages, CANDIDATES[0]!.id));
    }
    // Not vacuous: the sweep moves the first heading from page 1 to page 2.
    expect(firstHeadingPages).toContain(0);
    expect(firstHeadingPages).toContain(1);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Narrow chart columns
// ---------------------------------------------------------------------------------------------------------------

const THREE_CHARTS = doc(
  [
    {
      id: "row",
      type: "stack",
      props: { direction: "horizontal" },
      children: ["one", "two", "three"].map((id) => ({
        id,
        type: "chart",
        title: `Chart ${id}`,
        dataset: "monthly",
        props: { chartType: "bar", x: "month", series: [{ field: "revenue" }] },
      })),
    },
  ],
  {
    monthly: {
      type: "inline",
      columns: [
        { key: "month", label: "Month", type: "string" },
        {
          key: "revenue",
          label: "Revenue",
          type: "number",
          format: { style: "currency", maximumFractionDigits: 0 },
        },
      ],
      rows: [
        { month: "Jul", revenue: 101000 },
        { month: "Aug", revenue: 122000 },
        { month: "Sep", revenue: 140000 },
      ],
    },
  },
);

// A column narrower than a half-width chart is zoomed down in print; the axis must still fit its labels.
test("three charts in a printed row show their whole y-axis labels", async ({ page }) => {
  await openDoc(page, THREE_CHARTS, { mode: "report", target: "print" });
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".recharts-yAxis-tick-labels text").first()).toBeAttached();
  const labels = await page.locator(".recharts-yAxis-tick-labels text").evaluateAll((all) =>
    all.map((label) => {
      const box = label.getBoundingClientRect();
      const svg = label.closest("svg")!.getBoundingClientRect();
      return {
        text: label.textContent,
        // How far the label sticks out of the left edge of the SVG, which clips it.
        cut: Math.max(0, Math.round((svg.left - box.left) * 10) / 10),
      };
    }),
  );
  expect(labels.length).toBeGreaterThanOrEqual(3);
  expect(labels.filter((label) => label.cut > 0.5)).toEqual([]);
});
