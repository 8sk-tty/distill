// Cover, page numbers and page breaks (ADR 0002 section D), observed in real Chromium PDFs.
//
// A document without `report` must print the text it printed before the cover, the page numbers and the
// section breaks existed, apart from one intended change: a cartesian chart with a single series has no
// legend any more (m3.md 3.10: a legend only for 2 or more series, or pie / donut), so the legend lines of
// the four single-series charts of monthly-report ("売上", "MRR", "売上", "売上") are gone from both
// references, and the table below them paginates at other rows (its header repeats on other pages). M7 (m7.md
// 3.3) narrowed print padding and gaps, which moved those repeated headers again; no other text changed. Two
// references hold that text, both compared with all whitespace removed (where a line wraps depends on the
// fonts):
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
// reference's), then temporarily end the always-on test with
//   writeFileSync(
//     new URL("./pages.monthly-report.base.nocharts.txt", import.meta.url),
//     `${(await printWithoutCharts(page)).map((p) => p.text).join("\n\f\n")}\n`,
//   );
//
// pages.monthly-report.base.txt was the PDF text of samples/clean/monthly-report.json as printed by the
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
//        EXTRACT_OUT=/absolute/path/base.txt pnpm --filter distill-e2e exec playwright test --project=chromium tests/zz-extract
//   5. Copy base.txt to e2e/tests/pages.monthly-report.base.txt, delete zz-extract.spec.ts, and run
//      `git worktree remove ../tmp-layout-base`.
//
// Both files were then regenerated on macOS on feat/m3-foundation-parts--charts (after merging the stage
// branch, ffc4250), for the legend change above only. Proof: with the single-series legend put back
// temporarily, the output equalled the OLD files exactly (the table changes of T4 alter nothing in this
// sample), so the whole difference is the removed legend lines and the page breaks that follow. To redo it,
// write the text of the always-on and the darwin test to the two files (as in the recipe above) and check
// the `git diff` shows only that.
//
// The last describe ("one long section on the 3 print paths") prints samples/clean/section-print-many.json, one
// chapter of 16 blocks on several pages, through all 3 print paths (target="print", the print button, Ctrl+P) and
// compares their text page by page. A sweep over filler lines moves the pair and the nested heading across the
// bottom of page 1.
//
// Every sweep (a block moved across the bottom of a page by 1 line of filler at a time), this one included, is ONE
// document of independent instances, every one starting a page of its own, printed once (twice when compared with
// the document without the keep rules): see "Sweeps: many instances in ONE document" below. Printing one document
// per filler length took minutes on the CI runner.
//
// Headings are found by their title, never by their section number.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { devices, expect, test, type BrowserContext, type Page } from "@playwright/test";
import { occurrences, PAGE_STRIDE, parsePdf, type PdfPage } from "../fixtures/pdf.ts";
import { e2eUrl, SAMPLES_DIR } from "../fixtures/samples.ts";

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
  // A sweep document holds dozens of instances (and charts), so it may take longer than one sample to be ready.
  await expect(root).toHaveAttribute("data-distill-ready", "true", { timeout: 60_000 });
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

/**
 * Every keep-with-next rule of `styles/print/base.css` switched off (the headings, the block headers and the
 * cards, which hold the keep rule of an unsplittable table), and any `::after` under a heading or a block header taken away (a px reserve, the way the
 * rules worked before), so a page break falls wherever the content puts it. The layout is the same (cards stay
 * block-level), only the choice of where a page ends differs. A block that fits where it is has the same number of
 * pages with and without these rules; the sweeps below compare the two, so they fail when a rule (or a px reserve
 * under a header) pushes a block that fits over a page boundary. Appended after load, unlayered: it beats the layer.
 */
const HEADERS =
  "[data-ds-block-title], [data-ds-section-level] > :is(h2, h3, h4, h5, h6), [data-ds-candidate-heading]";
const NO_KEEP_RULES =
  `.ds-root :is(${HEADERS}, [data-ds-card]) { break-after: auto !important; break-inside: auto !important; } ` +
  `.ds-root :is(${HEADERS})::after, .ds-root :is(${HEADERS}) *::after { content: none !important; }`;

/**
 * `document` as it prints (`target="print"`), and as it prints with the keep rules off (`NO_KEEP_RULES`): the PDFs
 * of the two. Each is ONE print, whatever the number of instances in the document (see `sweepDoc`).
 */
async function printWithAndWithoutRules(
  page: Page,
  document: unknown,
): Promise<{ withRules: PdfPage[]; withoutRules: PdfPage[] }> {
  const withRules = await printDoc(page, document);
  await openDoc(page, document, { mode: "report", target: "print" });
  await page.addStyleTag({ content: NO_KEEP_RULES });
  return { withRules, withoutRules: await pdf(page) };
}

/** The pages each of the `count` instances of a `sweepDoc` takes, with the keep rules and without (`instanceSpans`). */
async function spansWithAndWithoutRules(
  page: Page,
  document: unknown,
  count: number,
): Promise<{ withRules: number[]; withoutRules: number[] }> {
  const printed = await printWithAndWithoutRules(page, document);
  return {
    withRules: instanceSpans(printed.withRules, count),
    withoutRules: instanceSpans(printed.withoutRules, count),
  };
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
// Sweeps: many instances in ONE document
// ---------------------------------------------------------------------------------------------------------------
//
// A sweep moves one block across the bottom of a page by changing how much filler is above it. Printing one
// document per filler length costs a print each (seconds on CI: the old sweeps took minutes). A sweep here is ONE
// document: instance i is a filler of its own length that starts a page (`print.breakBefore: true`), then the block,
// so every instance sits at the top of a page and the instances do not move each other. What a document of one
// instance said is read per instance from the PDF:
// - the page of an instance's filler is where it starts (`instanceStarts`), so a page index is made relative to it;
// - the pages an instance takes are those from its filler to the next one's, and the last one's to the end of the
//   document (`instanceSpans`): what the page count of the document of that instance alone was, blank-looking pages
//   (the end of a card, a chart's plot) included, which a search for text cannot see;
// - every text an instance prints carries its two-digit tag (`tag`), so a title or a row of one instance is never
//   found for another ("03" is no start of "13"), and every id is made of the tag.
// One more print, with `NO_KEEP_RULES`, gives the same spans without the keep rules to compare with.

/** The number of a sweep instance as two digits: a sweep has fewer than 100 instances, and no tag starts another. */
const tag = (i: number) => String(i).padStart(2, "0");

/** `from`, `from + 1` ... `to`. */
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, n) => from + n);

/** What one instance puts in the document: its blocks (first the filler) and the datasets they name. */
interface SweepInstance {
  children: unknown[];
  datasets?: Record<string, unknown>;
}

/** The instances one after the other in one document (`datasets` is what they share). */
const sweepDoc = (instances: SweepInstance[], datasets: Record<string, unknown> = {}) =>
  doc(
    instances.flatMap((instance) => instance.children),
    Object.assign({}, datasets, ...instances.map((instance) => instance.datasets ?? {})),
  );

/**
 * The filler of instance `i`: `lines` one-line paragraphs ("Fill03 line 1."), on a page of its own. `startsPage` is
 * false for a filler that is not a child of the root and starts under something that does (a chapter).
 */
const sweepFiller = (i: number, lines: number, startsPage = true) =>
  note(
    `fill${tag(i)}`,
    Array.from({ length: lines }, (_, n) => `Fill${tag(i)} line ${n + 1}.`).join("\n\n"),
    startsPage ? { print: { breakBefore: true } } : {},
  );

/** The page (0-based) each of the first `count` instances starts on: the page of its filler's first line. */
function instanceStarts(pages: PdfPage[], count: number): number[] {
  const starts = range(0, count - 1).map((i) => firstPage(pages, `Fill${tag(i)} line 1.`));
  expect(
    starts.every((start, i) => i === 0 || start > starts[i - 1]!),
    `the instances start on pages ${starts}, one after the other`,
  ).toBe(true);
  return starts;
}

/** The number of pages each of the first `count` instances takes (see the comment above). */
function instanceSpans(pages: PdfPage[], count: number): number[] {
  const starts = instanceStarts(pages, count);
  return starts.map((start, i) => (starts[i + 1] ?? pages.length) - start);
}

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

  test("without `report`, the printed text outside charts is the reference's (the base branch's, minus single-series legends)", async ({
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

  test("without `report`, the whole printed text is the reference's (the base branch's, minus single-series legends; darwin)", async ({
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
    // Two documents (every block with `keepTogether`, and none), each of 11 instances (14 to 34 filler lines in steps
    // of 2), each on a page of its own, one print each.
    test.setTimeout(120_000);
    const FILLS = range(7, 17).map((n) => n * 2);
    const KEPT = 8;
    const pagesOfKept = async (print?: { keepTogether: boolean }) => {
      const pages = await printDoc(
        page,
        sweepDoc(
          FILLS.map((fill, i) => ({
            children: [
              sweepFiller(i, fill),
              note(
                `kept${tag(i)}`,
                Array.from({ length: KEPT }, (_, n) => `Kept${tag(i)} paragraph ${n + 1}.`).join(
                  "\n\n",
                ),
                print ? { print } : {},
              ),
            ],
          })),
        ),
      );
      const starts = instanceStarts(pages, FILLS.length);
      return FILLS.map((_, i) =>
        Array.from(
          { length: KEPT },
          (__, n) => firstPage(pages, `Kept${tag(i)} paragraph ${n + 1}.`) - starts[i]!,
        ),
      );
    };

    const kept = await pagesOfKept({ keepTogether: true });
    const plain = await pagesOfKept();
    let splitWithout = 0;
    let movedWith = 0;
    for (const [i, fill] of FILLS.entries()) {
      expect(new Set(kept[i]).size, `one page after ${fill} filler lines: ${kept[i]}`).toBe(1);
      if (kept[i]![0]! > 0) movedWith++;
      if (new Set(plain[i]).size > 1) splitWithout++;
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
    // One document of 17 instances (18 to 34 filler lines, about one text line per step across the bottom of page
    // 1), each on a page of its own, one print.
    test.setTimeout(120_000);
    const FILLS = range(18, 34);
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
    const idOf = (candidate: { id: string }, i: number) => `${candidate.id}-${tag(i)}`;
    const headerOf = (candidate: { header: string }, i: number) => `${candidate.header} ${tag(i)}`;
    const pages = await printDoc(
      page,
      sweepDoc(
        FILLS.map((fill, i) => ({
          children: [
            sweepFiller(i, fill),
            {
              id: `scenario${tag(i)}`,
              type: "switch",
              props: { control: "tabs", label: "Scenario", printAs: "all" },
              children: CANDIDATES.map((c) => ({
                id: idOf(c, i),
                type: "table",
                dataset: idOf(c, i),
              })),
            },
          ],
          datasets: Object.fromEntries(
            CANDIDATES.map((c) => [idOf(c, i), table(idOf(c, i), headerOf(c, i))]),
          ),
        })),
      ),
    );

    const starts = instanceStarts(pages, FILLS.length);
    const firstHeadingPages = FILLS.map((fill, i) => {
      for (const candidate of CANDIDATES) {
        const heading = headingPage(pages, idOf(candidate, i));
        const header = pages.findIndex((p) =>
          p.text.toLowerCase().includes(headerOf(candidate, i).toLowerCase()),
        );
        expect(header, `${candidate.id} after ${fill} filler lines`).toBe(heading);
      }
      return headingPage(pages, idOf(CANDIDATES[0]!, i)) - starts[i]!;
    });
    // Not vacuous: the sweep moves the first heading from page 1 to page 2.
    expect(firstHeadingPages).toContain(0);
    expect(firstHeadingPages).toContain(1);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// A block's title and description are kept with the block
// ---------------------------------------------------------------------------------------------------------------

test.describe("a titled and described block is not split from its title", () => {
  test("title, description and the first row are on one page at every position of the page bottom", async ({
    page,
  }) => {
    // One document of 17 instances (18 to 34 filler lines, about one text line per step across the bottom of page
    // 1), each on a page of its own, one print.
    test.setTimeout(120_000);
    const FILLS = range(18, 34);
    const pages = await printDoc(
      page,
      sweepDoc(
        FILLS.map((fill, i) => ({
          children: [
            sweepFiller(i, fill),
            {
              id: `ledger${tag(i)}`,
              type: "table",
              title: `Titled ledger ${tag(i)}`,
              description: `Described ledger note ${tag(i)}.`,
              dataset: `ledger${tag(i)}`,
            },
          ],
          datasets: {
            [`ledger${tag(i)}`]: {
              type: "inline",
              columns: [
                { key: "name", label: "Name", type: "string" },
                { key: "value", label: "Amount", type: "number" },
              ],
              rows: Array.from({ length: 4 }, (_, n) => ({
                name: `Ledger${tag(i)} row ${n + 1}`,
                value: n + 1,
              })),
            },
          },
        })),
      ),
    );
    const starts = instanceStarts(pages, FILLS.length);
    const titlePages = FILLS.map((fill, i) => {
      const title = headingPage(pages, `Titled ledger ${tag(i)}`);
      expect(
        headingPage(pages, `Described ledger note ${tag(i)}.`),
        `description after ${fill} filler lines`,
      ).toBe(title);
      expect(
        firstPage(pages, `Ledger${tag(i)} row 1`),
        `first row after ${fill} filler lines`,
      ).toBe(title);
      return title - starts[i]!;
    });
    // Not vacuous: the sweep moves the title block from page 1 to page 2.
    expect(titlePages).toContain(0);
    expect(titlePages).toContain(1);
  });
});

test.describe("a short titled block that fits is not moved to a new page by keeping its title", () => {
  // A block that fits where it is must not be pushed over a page boundary for its title: a block at the end of
  // its instance (the next instance's filler starts a page, or the document ends) would then add a page that holds
  // only that block. The reference is the same document with the keep
  // rules off (`NO_KEEP_RULES`), at every position of the page bottom. The two have the same number of pages
  // whenever the block fits, and also when it does not (the title is then left on page 1 with the rules off, and
  // moves with the block with them on: 2 pages either way). A rule that asked for more than the block needs
  // (a px reserve under the header, the old `::after`) makes the first count larger and fails the comparison.
  // Each test is ONE document of 25 instances (14 to 38 filler lines), each on a page of its own (the filler
  // starts a page), printed twice: with the keep rules and with `NO_KEEP_RULES`. The pages of an instance are those
  // from its filler to the next one's (the last one's end at the document's), which is what the document's page
  // count was when each instance was a document of its own.
  const oneRow = {
    one: {
      type: "inline",
      columns: [
        { key: "name", label: "Name", type: "string" },
        { key: "value", label: "Amount", type: "number" },
      ],
      rows: [{ name: "Only row", value: 1 }],
    },
    monthly: {
      type: "inline",
      columns: [
        { key: "month", label: "Month", type: "string" },
        { key: "revenue", label: "Revenue", type: "number" },
      ],
      rows: [
        { month: "Jul", revenue: 101000 },
        { month: "Aug", revenue: 122000 },
        { month: "Sep", revenue: 140000 },
      ],
    },
  };
  const FILLS = range(14, 38);
  const shortBlocks: Record<string, (i: number) => unknown> = {
    "a titled one-row table": (i) => ({
      id: `tail${tag(i)}`,
      type: "table",
      title: "Short titled table",
      dataset: "one",
    }),
    "a titled short chart": (i) => ({
      id: `tail${tag(i)}`,
      type: "chart",
      title: "Short titled chart",
      dataset: "monthly",
      props: { chartType: "bar", x: "month", series: [{ field: "revenue" }] },
    }),
    "a titled markdown of one line": (i) => ({
      id: `tail${tag(i)}`,
      type: "markdown",
      title: "Short titled note",
      props: { content: "One line." },
    }),
    "a titled KPI grid of one item": (i) => ({
      id: `tail${tag(i)}`,
      type: "kpi_grid",
      title: "Short titled KPIs",
      props: { items: [{ label: "Orders", value: 12 }] },
    }),
  };

  for (const [name, block] of Object.entries(shortBlocks)) {
    test(`${name}, followed by a page break, adds no page and does not move`, async ({ page }) => {
      test.setTimeout(120_000);
      const { withRules, withoutRules } = await spansWithAndWithoutRules(
        page,
        sweepDoc(
          FILLS.map((fill, i) => ({ children: [sweepFiller(i, fill), block(i)] })),
          oneRow,
        ),
        FILLS.length,
      );
      expect(withRules, "pages of 14..38 filler lines, with the keep rules").toEqual(withoutRules);
      // Not vacuous: the sweep crosses the page boundary (one page, then two).
      expect(new Set(withoutRules).size).toBeGreaterThan(1);
    });
  }

  test("a titled markdown with a long body still keeps its title with its first line", async ({
    page,
  }) => {
    // The body goes on for pages, so the keep-with-next break rules alone have to keep the title off the page bottom.
    // One document of 21 instances (18 to 38 filler lines), each on a page of its own, one print.
    test.setTimeout(120_000);
    const LONG = range(18, 38);
    const pages = await printDoc(
      page,
      sweepDoc(
        LONG.map((fill, i) => ({
          children: [
            sweepFiller(i, fill),
            {
              id: `tail${tag(i)}`,
              type: "markdown",
              title: `Long titled note ${tag(i)}`,
              props: {
                content: Array.from(
                  { length: 40 },
                  (_, n) => `Body${tag(i)} paragraph ${n + 1}.`,
                ).join("\n\n"),
              },
            },
          ],
        })),
      ),
    );
    const starts = instanceStarts(pages, LONG.length);
    const titlePages = LONG.map((fill, i) => {
      const title = headingPage(pages, `Long titled note ${tag(i)}`);
      expect(
        firstPage(pages, `Body${tag(i)} paragraph 1.`),
        `first line after ${fill} filler lines`,
      ).toBe(title);
      return title - starts[i]!;
    });
    expect(titlePages).toContain(0);
    expect(titlePages).toContain(1);
  });
});

test.describe("a section heading, a titled block under it and the block's first row travel together", () => {
  // The heading, the block's header (title and description) and the first row are one group, whatever the
  // header's height: a description of 1, 2 and 3 lines makes it taller, and the group has to move as one.
  // One document per description: 21 chapters (14 to 34 filler lines), each on a page of its own, one print.
  const SENTENCE = "This description is written to wrap over several lines of the printed page.";
  const descriptions: Record<string, string> = {
    "a one-line description": "Short note.",
    "a 2-line description": `${SENTENCE} ${SENTENCE}`,
    "a 3-line description": `${SENTENCE} ${SENTENCE} ${SENTENCE} ${SENTENCE}`,
  };
  const FILLS = range(14, 34);

  for (const [name, description] of Object.entries(descriptions)) {
    test(`${name}: the heading is on the page of the title, the description and the first row`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
      const pages = await printDoc(
        page,
        sweepDoc(
          FILLS.map((fill, i) => ({
            children: [
              section(
                `chapter${tag(i)}`,
                `Sweep chapter ${tag(i)}`,
                [
                  // The chapter starts the page; the filler is the first thing under its heading.
                  sweepFiller(i, fill, false),
                  section(`inner${tag(i)}`, `Sweep heading ${tag(i)}`, [
                    {
                      id: `ledger${tag(i)}`,
                      type: "table",
                      title: `Sweep ledger ${tag(i)}`,
                      description,
                      dataset: `ledger${tag(i)}`,
                    },
                  ]),
                ],
                { print: { breakBefore: true } },
              ),
            ],
            datasets: {
              [`ledger${tag(i)}`]: {
                type: "inline",
                columns: [
                  { key: "name", label: "Name", type: "string" },
                  { key: "value", label: "Amount", type: "number" },
                ],
                rows: Array.from({ length: 6 }, (_, n) => ({
                  name: `Ledger${tag(i)} row ${n + 1}`,
                  value: n + 1,
                })),
              },
            },
          })),
        ),
      );
      const starts = instanceStarts(pages, FILLS.length);
      const headingPages = FILLS.map((fill, i) => {
        const heading = headingPage(pages, `Sweep heading ${tag(i)}`);
        const label = `after ${fill} filler lines`;
        expect(headingPage(pages, `Sweep ledger ${tag(i)}`), `title ${label}`).toBe(heading);
        expect(firstPage(pages, `Ledger${tag(i)} row 1`), `first row ${label}`).toBe(heading);
        return heading - starts[i]!;
      });
      // Not vacuous: the sweep moves the heading from page 1 to page 2.
      expect(headingPages).toContain(0);
      expect(headingPages).toContain(1);
    });
  }
});

test.describe("a titled markdown with a small table that fits is not moved by keeping its title", () => {
  // A short markdown with a small table (GFM, inside markdown) fits where it is, so it must add no page and not
  // move, compared with the same document with the keep rules off (`NO_KEEP_RULES`). One document of 63 instances
  // (18 to 38 filler lines, each with 0 to 2 list lines after it), each on a page of its own, printed with and
  // without the keep rules; the pages of an instance are those from its filler to the next one's.
  const GFM = "| Name | Amount |\n| --- | --- |";
  // About one text line per step, and 0 to 2 list lines (shorter than a paragraph) between the steps.
  const STEPS = range(18, 38).flatMap((fill) => range(0, 2).map((extra) => ({ fill, extra })));

  test("followed by a page break, it adds no page and does not move", async ({ page }) => {
    test.setTimeout(120_000);
    const { withRules, withoutRules } = await spansWithAndWithoutRules(
      page,
      sweepDoc(
        STEPS.map(({ fill, extra }, i) => ({
          children: [
            sweepFiller(i, fill),
            ...(extra > 0
              ? [
                  note(
                    `lines${tag(i)}`,
                    Array.from({ length: extra }, (_, n) => `- Extra ${n + 1}`).join("\n"),
                  ),
                ]
              : []),
            {
              id: `tail${tag(i)}`,
              type: "markdown",
              title: "Titled GFM note",
              props: { content: GFM },
            },
          ],
        })),
      ),
      STEPS.length,
    );
    expect(
      withRules,
      "pages of 18..38 filler lines and 0..2 list lines, with the keep rules",
    ).toEqual(withoutRules);
    // Not vacuous: the sweep crosses the page boundary (one page, then two).
    expect(new Set(withoutRules).size).toBeGreaterThan(1);
  });
});

test.describe("a tall titled markdown with a one-row GFM table is not pushed by keeping its title", () => {
  // A GFM table with one body row is not a table block: the card around it splits between the paragraphs, so a tall
  // markdown that starts low on a page is not moved whole (the title keeps company with its first paragraph).
  // Pushing it makes page 2 hold the whole card plus what follows (here, a block of 8 lines that fits after the card
  // only when the card has started on page 1), which adds a third page; with the keep rules off the document is two.
  // One document of 15 instances (6 to 20 filler lines), each on a page of its own, printed with and without the
  // keep rules; the pages of an instance are those from its filler to the next one's.
  const ONE_ROW = "| Name | Amount |\n| --- | --- |\n| Only | 1 |";
  const tall = Array.from({ length: 22 }, (_, i) => `Tall line ${i + 1}.`).join("\n\n");
  const FILLS = range(6, 20);

  test("followed by 8 lines, the pages are those of the document without the keep rules", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const { withRules, withoutRules } = await spansWithAndWithoutRules(
      page,
      sweepDoc(
        FILLS.map((fill, i) => ({
          children: [
            sweepFiller(i, fill),
            {
              id: `tail${tag(i)}`,
              type: "markdown",
              title: "Tall titled note",
              props: { content: `${tall}\n\n${ONE_ROW}` },
            },
            note(
              `after${tag(i)}`,
              Array.from({ length: 8 }, (_, n) => `After line ${n + 1}.`).join("\n\n"),
            ),
          ],
        })),
      ),
      FILLS.length,
    );
    expect(withRules, "pages of 6..20 filler lines, with the keep rules").toEqual(withoutRules);
    // Not vacuous: the document is two pages whichever way the card splits (a third page is the push).
    expect(new Set(withoutRules)).toEqual(new Set([2]));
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

// Two Y axes in a zoomed-out print column: each axis is sized by its OWN widest label. The right axis (a small rate,
// "2.4") must not be given the width of the left one ("$101,000"): that would leave empty space beside the plot.
const THREE_DUAL = doc(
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
        props: {
          chartType: "bar",
          x: "month",
          series: [{ field: "revenue" }, { field: "rate", type: "line", axis: "secondary" }],
        },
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
        { key: "rate", label: "Rate", type: "number" },
      ],
      rows: [
        { month: "Jul", revenue: 101000, rate: 2.1 },
        { month: "Aug", revenue: 122000, rate: 2.4 },
        { month: "Sep", revenue: 140000, rate: 3.1 },
      ],
    },
  },
);

test("two-axis charts in a printed row: each axis is sized by its own labels", async ({ page }) => {
  await openDoc(page, THREE_DUAL, { mode: "report", target: "print" });
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".recharts-yAxis-tick-labels text").first()).toBeAttached();
  // Per chart: how far each axis' widest label is from the edge of the SVG on its outer side.
  const charts = await page
    .locator("[data-distill-chart-plot] svg.recharts-surface")
    .evaluateAll((svgs) =>
      svgs.map((svg) => {
        const frame = svg.getBoundingClientRect();
        const edge = (axis: string) => {
          const boxes = [
            ...svg.querySelectorAll(`.recharts-yAxis-tick-labels text.distill-chart-y-${axis}`),
          ].map((t) => t.getBoundingClientRect());
          return {
            count: boxes.length,
            left: Math.min(...boxes.map((b) => b.left)) - frame.left,
            right: frame.right - Math.max(...boxes.map((b) => b.right)),
          };
        };
        return { primary: edge("primary"), secondary: edge("secondary") };
      }),
    );
  expect(charts).toHaveLength(3);
  for (const c of charts) {
    expect(c.primary.count).toBeGreaterThan(0);
    expect(c.secondary.count).toBeGreaterThan(0);
    // not cut off on the outer side
    expect(c.primary.left).toBeGreaterThanOrEqual(-0.5);
    expect(c.secondary.right).toBeGreaterThanOrEqual(-0.5);
    // the right axis has no width to spare beyond its own labels (it was given the left axis' width before)
    expect(c.secondary.right).toBeLessThan(15);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// One long section on the 3 print paths
// ---------------------------------------------------------------------------------------------------------------

const MANY = "section-print-many";
const BUTTON_URL = `/e2e-print.html?${new URLSearchParams({ fixture: "sample-button", sample: `clean/${MANY}` })}`;

interface ManySample {
  root: { children: { children: unknown[] }[] };
}
const manySample = () =>
  JSON.parse(readFileSync(join(SAMPLES_DIR, "clean", `${MANY}.json`), "utf8")) as ManySample;

const CHAPTER = "Deep dive chapter";
const NESTED = "Regional detail";
const EMPTY = "Empty placeholder chapter";
const PAIR = ["Pair left cost trend", "Pair right orders trend"] as const;
const LEDGER_ROW = /^Ledger entry (\d{3})(Platform|Support|Billing|Growth)\$[\d,]+$/;
const LEDGER_HEADER = "EntryTeamAmount";
const LEDGER_ROWS = 48;
const NOTE_LINE = /^Review note (\d{2}):/;
const NOTES = 22;
/** The longest filler of the sweep across the page bottom (one copy of the chapter per length, 0 included). */
const FILL_MAX = 24;

/** The lines of a page that are inside its content box (the chart plots are hidden or ignored, the rest is text). */
const textLines = (p: PdfPage) => p.lines.filter((l) => l.y > 0 && l.y <= PAGE_STRIDE);

/** Page index and baseline of the first line that contains `text`. */
function lineOf(pages: PdfPage[], text: string): { page: number; y: number } {
  for (const [page, p] of pages.entries()) {
    const line = textLines(p).find((l) => l.text.includes(text));
    if (line) return { page, y: line.y };
  }
  throw new Error(`"${text}" is not printed`);
}

/** Every section and block title of the sample. A line that is one of them is not text of a block's body. */
function sampleTitles(): Set<string> {
  const titles = new Set<string>();
  const walk = (nodes: unknown[]) => {
    for (const node of nodes) {
      const { title, children } = node as { title?: string; children?: unknown[] };
      if (title) titles.add(title);
      walk(children ?? []);
    }
  };
  walk(manySample().root.children);
  return titles;
}

/**
 * No heading in `headingTitles` is left at a page bottom: a line of body text of what follows it is on the same
 * page. A block title (such as "East region" under "Regional detail") does not count, so a heading with only the
 * title of the next block under it fails.
 */
function expectHeadingsHaveTextBelow(pages: PdfPage[], headingTitles: string[]) {
  const titles = sampleTitles();
  const headings = headingTitles.map((title) => {
    const found = headingLines(pages, title);
    expect(found, `lines that are the heading "${title}"`).toHaveLength(1);
    return { title, ...found[0]! };
  });
  for (const heading of headings) {
    const body = textLines(pages[heading.page]!).filter(
      (l) => l.y > heading.y + 1 && !titles.has(l.text.trim().replace(/^\d+(?:\.\d+)* +/, "")),
    );
    expect(body.length, `body text under "${heading.title}" on its page`).toBeGreaterThan(0);
  }
}

/** Both halves of the pair are printed once, side by side: one page, one baseline. Returns that page. */
function expectPairTogether(pages: PdfPage[], label: string): number {
  expect(
    PAIR.map((title) => occurrences(pages, title)),
    `each half of the pair is printed once (${label})`,
  ).toEqual([[expect.any(Number)], [expect.any(Number)]]);
  const [left, right] = PAIR.map((title) => lineOf(pages, title)) as [
    { page: number; y: number },
    { page: number; y: number },
  ];
  expect(right.page, `both halves on one page (${label})`).toBe(left.page);
  expect(Math.abs(right.y - left.y), `both titles on one line (${label})`).toBeLessThan(1);
  return left.page;
}

/**
 * Where the nested section lands in this sample as it is today: its heading is on the page of the end of the block
 * before it (it flows on, no page break) and is not the first line of its page. This is NOT a rule: when the
 * heading and the start of the nested section do not fit under that block, the product moves the heading to the
 * next page on purpose (the sweep below shows it). A change of fonts, margins or text length can move it; then
 * adjust the sample, not the renderer.
 */
function expectNestedPlacementOfTheSample(pages: PdfPage[]) {
  const nested = headingPage(pages, NESTED);
  expect(nested, "the nested heading is on the page of the end of the block before it").toBe(
    lineOf(pages, "ENDTRENDS").page,
  );
  expect(
    textLines(pages[nested]!)[0]!.text,
    "the page of the nested heading does not start with it",
  ).not.toContain(NESTED);
}

/** The rules of one long section that hold wherever the page breaks fall (3 pages or more, no sample layout). */
function expectChapterLayout(pages: PdfPage[]) {
  expect(pages.length, "pages").toBeGreaterThanOrEqual(3);
  pages.forEach((p, i) => expect(textLines(p).length, `page ${i + 1} has text`).toBeGreaterThan(0));

  // No section heading ends a page.
  expectHeadingsHaveTextBelow(pages, [CHAPTER, NESTED]);

  // The pair: both halves are printed once, side by side.
  expectPairTogether(pages, "the sample");

  // The empty section prints nothing, not even its heading.
  expect(occurrences(pages, EMPTY), "the empty section's title").toEqual([]);

  // The tall table: every row once and in order, on 2+ pages, with its header on each of them.
  const rows = pages.flatMap((p, pageIndex) =>
    textLines(p).flatMap((l) => {
      const match = LEDGER_ROW.exec(l.text);
      return match ? [{ pageIndex, y: l.y, no: Number(match[1]) }] : [];
    }),
  );
  expect(
    rows.map((r) => r.no),
    "ledger rows",
  ).toEqual(Array.from({ length: LEDGER_ROWS }, (_, i) => i + 1));
  const rowPages = [...new Set(rows.map((r) => r.pageIndex))];
  expect(rowPages.length, "the ledger table spans several pages").toBeGreaterThanOrEqual(2);
  // Taller than one page: the pieces of the table (header to last row, on each page) add up to more than a page, so
  // it could not have fitted on one, rather than a short table that happens to cross a page break.
  const tableHeight = rowPages.reduce((sum, pageIndex) => {
    const header = textLines(pages[pageIndex]!).find((l) => l.text === LEDGER_HEADER);
    const last = rows.filter((r) => r.pageIndex === pageIndex).at(-1);
    return sum + (header && last ? last.y - header.y : 0);
  }, 0);
  expect(tableHeight, "the ledger table is taller than one page").toBeGreaterThan(PAGE_STRIDE);
  expect(occurrences(pages, LEDGER_HEADER), "one header on each page of rows").toEqual(
    rows.map((r) => r.pageIndex).filter((index, i, all) => all.indexOf(index) === i),
  );
  for (const pageIndex of rowPages) {
    const lines = textLines(pages[pageIndex]!);
    const first = lines.findIndex((l) => LEDGER_ROW.test(l.text));
    expect(
      lines[first - 1]?.text,
      `page ${pageIndex + 1}: the header is the line right above the first row`,
    ).toBe(LEDGER_HEADER);
  }

  // The tall markdown: every paragraph once and in order, on 2+ pages.
  const notes = pages.flatMap((p, pageIndex) =>
    textLines(p).flatMap((l) => {
      const match = NOTE_LINE.exec(l.text);
      return match ? [{ pageIndex, no: Number(match[1]) }] : [];
    }),
  );
  expect(
    notes.map((n) => n.no),
    "review notes",
  ).toEqual(Array.from({ length: NOTES }, (_, i) => i + 1));
  expect(
    new Set(notes.map((n) => n.pageIndex)).size,
    "the notes span pages",
  ).toBeGreaterThanOrEqual(2);
}

const COPY = "[data-distill-print-copy]";
type PrintCounter = {
  __printCalls: number;
  __printState: { marker: boolean; copies: number }[];
};
type PrintPath = "direct" | "button" | "ctrl-p";

/** The three ways the sample reaches the printer, each with the inside of the charts left blank. */
const PRINT_PATHS: Record<PrintPath, (page: Page) => Promise<PdfPage[]>> = {
  /** `target="print"`: the print tree on screen (what a server hands to `page.pdf()`). */
  direct: async (page) => {
    await page.goto(e2eUrl(`clean/${MANY}`, { mode: "report", target: "print" }));
    await expectReady(page);
    return printWithoutCharts(page);
  },
  /** The host's button (`useDistillPrint`): `window.print` is a stub, the PDF is taken while the print copy is up. */
  button: async (page) => {
    await page.addInitScript((copy) => {
      const w = window as unknown as PrintCounter;
      w.__printCalls = 0;
      w.__printState = [];
      window.print = () => {
        w.__printCalls++;
        w.__printState.push({
          marker: document.documentElement.hasAttribute("data-distill-printing"),
          copies: document.querySelectorAll(copy).length,
        });
      };
    }, COPY);
    await page.goto(BUTTON_URL);
    await expectReady(page);
    await page.locator("#print-button").click();
    await expect
      .poll(() => page.evaluate(() => (window as unknown as PrintCounter).__printCalls), {
        timeout: 30_000,
      })
      .toBe(1);
    // `page.pdf()` fires `beforeprint`, whose fallback redraws the print tree from the screen renderer, so the text
    // alone would match `direct` even if the print copy were missing. Check that the copy is what gets printed: it
    // was in the DOM under the marker when `window.print` ran, and is still there now (the dialog is "open").
    expect(
      await page.evaluate(() => (window as unknown as PrintCounter).__printState),
      "window.print ran with the marker set and one print copy",
    ).toEqual([{ marker: true, copies: 1 }]);
    await expect(page.locator(COPY), "the print copy is still mounted").toHaveCount(1);
    await expect(
      page.locator("html[data-distill-printing]"),
      "the marker is still set",
    ).toHaveCount(1);
    return printWithoutCharts(page);
  },
  /**
   * Ctrl+P from the screen view: `page.pdf()` fires `beforeprint`, which redraws the print tree.
   * Ctrl+P prints the host's own page (ADR 0003: no named `@page`; the paper and margins are the host's or the
   * browser's), so this host declares the same A4 / 12mm page as `distill-a4`, as an unnamed `@page`. Passing the
   * margins to `page.pdf()` instead gives a content box about 2px taller per page, so the lines break elsewhere and
   * no page-by-page comparison with the other two paths is possible (a difference of the harness, not of the product).
   */
  "ctrl-p": async (page) => {
    await page.goto(e2eUrl(`clean/${MANY}`, { mode: "report" }));
    await expectReady(page);
    await page.addStyleTag({ content: "@page { size: 210mm 297mm; margin: 12mm; }" });
    return printWithoutCharts(page);
  },
};

// Reads the JSON only, so it sits outside the describe below (whose `beforeAll` prints three PDFs).
test(`${MANY} is one top-level section of 15 or more content blocks`, () => {
  const { root } = manySample();
  expect(root.children, "one section under the root").toHaveLength(1);
  const CONTAINERS = ["section", "grid", "stack", "switch", "page_break"];
  const count = (nodes: unknown[]): number =>
    nodes.reduce<number>((sum, node) => {
      const { type, children } = node as { type: string; children?: unknown[] };
      return sum + (CONTAINERS.includes(type) ? 0 : 1) + count(children ?? []);
    }, 0);
  expect(count(root.children[0]!.children)).toBeGreaterThanOrEqual(15);
});

test.describe("one long section on the 3 print paths", () => {
  test.describe.configure({ mode: "serial", timeout: 120_000 });
  let context: BrowserContext;
  const printed = {} as Record<PrintPath, PdfPage[]>;

  // A context of its own (the 3 prints are taken once for all tests below) with the project's device
  // (`devices["Desktop Chrome"]`, as in playwright.config.ts) and the `use` options the fixtures expose; only the
  // viewport is taller. The runner records its trace and keeps it when something fails, as for the other tests.
  test.beforeAll(async ({ browser, baseURL, locale, timezoneId, reducedMotion }) => {
    context = await browser.newContext({
      ...devices["Desktop Chrome"],
      baseURL,
      locale,
      timezoneId,
      reducedMotion,
      viewport: { width: 1000, height: 1200 },
    });
    for (const [path, print] of Object.entries(PRINT_PATHS) as [PrintPath, never][]) {
      const page = await context.newPage();
      printed[path] = await (print as (p: Page) => Promise<PdfPage[]>)(page);
      await page.close();
    }
  });
  test.afterAll(async () => {
    await context?.close();
  });

  for (const path of Object.keys(PRINT_PATHS) as PrintPath[]) {
    test(`${path}: pages are filled, nothing is split or lost`, () => {
      expectChapterLayout(printed[path]);
    });
    test(`${path}: the nested heading lands where this sample puts it`, () => {
      expectNestedPlacementOfTheSample(printed[path]);
    });
  }

  test("each page has the same text on the 3 paths", () => {
    const squeezedPages = (pages: PdfPage[]) => pages.map((p) => squeeze(p.text));
    expect(squeezedPages(printed.button), "button").toEqual(squeezedPages(printed.direct));
    expect(squeezedPages(printed["ctrl-p"]), "ctrl-p").toEqual(squeezedPages(printed.direct));
  });
});

/** An id-suffixed copy of a node and its subtree, so that many copies can sit in one document. */
const suffixIds = (node: unknown, suffix: string): unknown => {
  const { id, children, ...rest } = node as { id: string; children?: unknown[] };
  return {
    ...rest,
    id: `${id}-${suffix}`,
    ...(children ? { children: children.map((child) => suffixIds(child, suffix)) } : {}),
  };
};

/**
 * The sample's chapter once per entry of `fills`, each with that many filler lines at its top. Each copy is a
 * top-level section, so it starts a page by the default section breaks, and what one copy does never moves another.
 * A copy ends with the nested section: the sweep asserts nothing about what follows it.
 */
function chapterSweep(fills: number[]) {
  const sample = manySample();
  const chapter = sample.root.children[0]!;
  const nested = chapter.children.findIndex((c) => (c as { title?: string }).title === NESTED);
  expect(nested, "the sample has the nested section").toBeGreaterThan(0);
  const copies = fills.map((fill) => ({
    ...chapter,
    children: [...(fill > 0 ? [filler(fill)] : []), ...chapter.children.slice(0, nested + 1)],
  }));
  return {
    ...sample,
    root: { ...sample.root, children: copies.map((copy, i) => suffixIds(copy, tag(i))) },
  };
}

/**
 * The pages of each of the `count` copies of a `chapterSweep`: from the page of its chapter heading to the next
 * copy's. A copy starts a page, so its pages read like the PDF of a document that held it alone.
 */
function chapterPages(pages: PdfPage[], count: number): PdfPage[][] {
  const starts = headingLines(pages, CHAPTER).map((heading) => heading.page);
  expect(starts, "one chapter heading per copy").toHaveLength(count);
  expect(new Set(starts).size, `every copy starts a page of its own: ${starts}`).toBe(count);
  return starts.map((start, i) => pages.slice(start, starts[i + 1] ?? pages.length));
}

test.describe("one long section moves its pair and its nested heading across a page bottom", () => {
  test("the pair stays whole and no heading ends a page at any position", async ({ page }) => {
    test.setTimeout(120_000);
    // About one text line per step, from the sample as it is to past the first page bottom.
    const fills = range(0, FILL_MAX);
    await openDoc(page, chapterSweep(fills), { mode: "report", target: "print" });
    // Chart axis labels are left out, so they never count as body text under a heading.
    const copies = chapterPages(await printWithoutCharts(page), fills.length);

    const seen = copies.map((pages, i) => {
      const fill = fills[i]!;
      expectHeadingsHaveTextBelow(pages, [CHAPTER, NESTED]);
      const pair = expectPairTogether(pages, `after ${fill} filler lines`);

      const intro = lineOf(pages, "ENDSUMMARY");
      const trends = lineOf(pages, "ENDTRENDS");
      return {
        fill,
        pair,
        nested: headingPage(pages, NESTED),
        // Room left under the block before the moved element.
        introGap: pair > intro.page ? PAGE_STRIDE - intro.y : 0,
        trendsGap: headingPage(pages, NESTED) > trends.page ? PAGE_STRIDE - trends.y : 0,
      };
    });

    // Not vacuous: the fillers push the pair, and then the nested heading, over the page-1 bottom. A gap above 0
    // means the element went to the next page although the block before it ended on the page before.
    const pairMoved = seen.filter((s) => s.introGap > 0).map((s) => s.fill);
    const headingMoved = seen.filter((s) => s.trendsGap > 0).map((s) => s.fill);
    expect(pairMoved.length, "some fill moved the pair to the next page").toBeGreaterThan(0);
    expect(
      headingMoved.length,
      "some fill moved the nested heading to the next page",
    ).toBeGreaterThan(0);
    expect(
      seen.filter((s) => s.introGap === 0 && s.trendsGap === 0).length,
      "some fill left both where the sample puts them",
    ).toBeGreaterThan(0);
  });
});
