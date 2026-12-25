// M3 print structure (m3.md section 5, S4 / X1): the same M3 sample is printed through each of the three print paths
// (print button, `target="print"`, Ctrl+P = `beforeprint` on the screen tree) and the PDF is checked for the same
// structure: A4 pages, text inside the content box, section headings (numbers and order as the screen shows them,
// never the last row of a page), no edit UI, closed content printed, nothing dark painted, "(hidden)" on a hidden
// legend entry, and the x-axis labels of every chart (m3-insight-edit, the closed-chart test of m3-collapse-report,
// the hidden-series test of m3-charts) whole inside their svg and at least 5px apart (`xTickViolations`, read from the
// DOM). The reader and its limits: ../fixtures/pdf.ts, ../spike-s4.md. `page.pdf()` is Chromium-only, so nothing here
// carries `@cross-browser`.
//
// Samples (samples/clean, rendered by name on the e2e print page):
//   m3-collapse-report  1 Summary, 2 Open by default, 3 / 4 / 5 closed sections, a page break
//   m3-insight-edit     1 Evidence (chart + table), 2 Reading (a closed section: insights, callout)
//   m3-charts           the combo chart with its legend; `hiddenSeries` hides its "cost" series
//   m3-tables           rowDetail with `print: "expanded"`; its title "Row detail" is kept with the table (never ends a page)
//   m3-rtl-ar           an Arabic section and a Japanese one (`dir=rtl`): 2 pages, the ASCII markers, the box
//   m3-parts            an image with alt text and caption, and a decorative one: in the print root, at least 16px a side, loaded (DOM)
//                       (the sample's pictures are 1x1, so the test declares a size for them)
// The page also builds cases no sample holds (`variant=`, apps/playground/src/e2e-print/m3-sample.tsx).
//
// Margin boxes: the cover and "Internal n / N" exist on `button` and `direct` only; Ctrl+P prints the host's page
// (ADR 0002), so the page counter is dropped from the body only where the path prints it
// (`marginBox: hasMarginBox(path)`), and by its position below the content box AND its trailing "n / N"; anything
// else, however low or far right, goes through the box check. The version banner ("This document needs Distill 0.3.0
// or later") is not content (bodyRows skips it).
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { CONTENT_PX } from "./support/pdf.ts";
import {
  BOX,
  PDF_OPTIONS,
  PRINT_PATHS,
  bodyRows,
  checkStructure,
  darkFills,
  flatRows,
  hasMarginBox,
  imageSizeViolations,
  openSample,
  printSample,
  printedText,
  xTickViolations,
  type PrintPath,
} from "../fixtures/print-structure.ts";
import { parsePdf, type PdfPage } from "../fixtures/pdf.ts";
import { e2eUrl } from "../fixtures/samples.ts";

test.use({ viewport: { width: 1000, height: 1200 } });
test.setTimeout(120_000);

const squash = (s: string) => s.replace(/\s+/g, "");
const EDIT_WORDS = /\b(Edit|Save|Cancel)\b|編集|保存/;

/** The section headings each sample prints, as its screen shows them (the first test below ties them to the screen). */
const HEADINGS = {
  "m3-collapse-report": [
    "1 Summary",
    "2 Open by default",
    "3 Closed by default (A)",
    "4 Closed by default (B)",
    "5 Closed on its own",
  ],
  "m3-insight-edit": ["1 Evidence", "2 Reading"],
} as const;

test.describe("the expected headings are the screen's", () => {
  for (const [sample, headings] of Object.entries(HEADINGS))
    test(sample, async ({ page }) => {
      await page.goto(e2eUrl(`clean/${sample}`, { mode: "report", width: 1000 }));
      await expect(page.locator("[data-distill-root]")).toHaveAttribute(
        "data-distill-ready",
        "true",
      );
      const screen = await page.locator("h2").allInnerTexts();
      // The toggle's open / closed mark (a glyph) is part of the screen heading, not of the title.
      expect(screen.map((h) => squash(h).replace(/[▸▾]/g, ""))).toEqual(headings.map(squash));
    });
});

/**
 * The two pictures of m3-parts are 1x1 data URIs. This serves the sample with `width` / `height` declared on them,
 * so each is drawn at a real size. A request it does not catch leaves them 1px, which `imageSizeViolations` reports.
 */
async function declareImageSize(page: Page): Promise<void> {
  const sample = JSON.parse(
    readFileSync(new URL("../../samples/clean/m3-parts.json", import.meta.url), "utf8"),
  ) as { root: unknown };
  const resize = (node: { type?: string; props?: object; children?: unknown[] }): void => {
    if (node.type === "image") Object.assign(node.props!, { width: 120, height: 80 });
    node.children?.forEach((child) => resize(child as typeof node));
  };
  resize(sample.root as Parameters<typeof resize>[0]);
  await page.route(/\/samples\/clean\/m3-parts\.json/, (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `export default ${JSON.stringify(sample)};`,
    }),
  );
}

for (const path of PRINT_PATHS) {
  test.describe(`print path: ${path}`, () => {
    test("m3-collapse-report: A4 pages, text in the content box, headings in order and never last, closed text printed, no toggle", async ({
      page,
    }) => {
      const { pages, facts } = await printSample(page, { sample: "m3-collapse-report", path });
      // Cover on page 0 for button / direct: 6 pages; Ctrl+P prints the report alone: 5 (the page break before-appendix).
      expect(pages.length).toBe(path === "ctrlp" ? 5 : 6);
      expect(
        checkStructure(pages, {
          headings: HEADINGS["m3-collapse-report"],
          marginBox: hasMarginBox(path),
        }),
      ).toEqual([]);
      // The print tree draws the same headings as the PDF shows.
      expect(facts.headings.map(squash)).toEqual(HEADINGS["m3-collapse-report"].map(squash));
      // Closed sections are printed: their text and the table in them.
      const text = printedText(pages, hasMarginBox(path));
      for (const marker of ["CLOSED-A-MARKER", "CLOSED-B-MARKER", "SOLO-MARKER"])
        expect(text, marker).toContain(marker);
      expect(text).toContain("MonthSalesCost");
      expect(text).toContain("Jan1,2026$120$80");
      // No collapse button in the tree, none of its words in the PDF.
      expect(facts.toggles).toBe(0);
      expect(
        flatRows(pages, hasMarginBox(path)).filter((r) => /^(Collapse|Expand)\b/.test(r.text)),
      ).toEqual([]);
      // Page-break block: "4 Closed by default (B)" opens a page (break before the appendix).
      const rows = flatRows(pages, hasMarginBox(path));
      const appendix = rows.find((r) => squash(r.text) === squash("4 Closed by default (B)"))!;
      expect(rows.filter((r) => r.page === appendix.page)[0]).toBe(appendix);
    });

    test("m3-collapse-report: the chart of a section that starts closed is drawn inside the content box", async ({
      page,
    }) => {
      const { pages, facts } = await printSample(page, {
        sample: "m3-collapse-report",
        path,
        query: { variant: "closed-chart" },
      });
      expect(
        checkStructure(pages, {
          headings: HEADINGS["m3-collapse-report"],
          marginBox: hasMarginBox(path),
        }),
      ).toEqual([]);
      expect(facts.charts.length, "the chart of the closed section is in the print tree").toBe(1);
      const chart = facts.charts[0]!;
      expect(chart.painted).toBeGreaterThan(0);
      expect(chart.left).toBeGreaterThanOrEqual(facts.root.left - 0.5);
      expect(chart.right).toBeLessThanOrEqual(facts.root.right + 0.5);
      expect(chart.right - chart.left).toBeLessThanOrEqual(CONTENT_PX + 0.5);
      expect(xTickViolations(facts), "x labels whole and apart").toEqual([]);
      // In the PDF: a blue bar on the page that holds the heading of the section, and no toggle.
      const heading = flatRows(pages, hasMarginBox(path)).find(
        (r) => squash(r.text) === squash("2 Open by default"),
      )!;
      expect(
        pages[heading.page]!.paints.some((p) => p.kind === "fill" && p.rect && p.colour[2] > 0.8),
        "a bar of the chart is painted on the page of its section",
      ).toBe(true);
      expect(facts.toggles).toBe(0);
    });

    test("m3-insight-edit: headings, no edit UI, the closed section and its callout are printed", async ({
      page,
    }) => {
      const { pages, facts } = await printSample(page, {
        sample: "m3-insight-edit",
        path,
        query: { editable: "1" },
      });
      expect(
        checkStructure(pages, {
          headings: HEADINGS["m3-insight-edit"],
          marginBox: hasMarginBox(path),
        }),
      ).toEqual([]);
      expect(facts.headings.map(squash)).toEqual(HEADINGS["m3-insight-edit"].map(squash));
      // The chart's last x label is whole (the CI-only failure: on Linux it overran its svg) and touches no other.
      expect(facts.xTicks.length, "the chart is in the print tree").toBeGreaterThan(0);
      expect(facts.xTicks[0]!.labels.length, "its x labels were read").toBeGreaterThan(1);
      expect(xTickViolations(facts)).toEqual([]);
      // No 「編集」/「保存」 in the print tree, none of the words in the PDF (the samples' own text has no such word).
      expect(facts.editUi).toBe(0);
      expect(flatRows(pages, hasMarginBox(path)).filter((r) => EDIT_WORDS.test(r.text))).toEqual(
        [],
      );
      expect(facts.toggles).toBe(0);
      const text = printedText(pages, hasMarginBox(path));
      for (const printed of [
        "AIreading",
        "Salesroseineverymonth;costrosemoreslowly.",
        "Reviewedreading",
        "Editedreading",
        "AIcalloutwaitingforreview.",
      ])
        expect(text, printed).toContain(printed);
      // The refs line numbers its targets with the section they sit in: both are in "1 Evidence".
      expect(text).toContain("Evidence1Salestrend·1Costtable");
    });

    test("m3-rtl-ar: two pages, the Arabic and the Japanese section each on its own, inside the content box", async ({
      page,
    }) => {
      const { pages, facts } = await printSample(page, {
        sample: "m3-rtl-ar",
        path,
        query: { dir: "rtl" },
      });
      const marginBox = hasMarginBox(path);
      // The Japanese section breaks before itself: the Arabic one is page 0, the Japanese one page 1 (no cover: `cover: false`).
      expect(pages.length).toBe(2);
      // The Arabic reads in visual order with stray spaces, so only the ASCII markers, the counts and the box are asserted;
      // `headings: []` because the PDF has no reliable text to compare the Arabic headings with.
      expect(checkStructure(pages, { headings: [], marginBox })).toEqual([]);
      expect(facts.headings.length, "section headings in the print tree").toBe(2);
      const rows = pages.map((p) => bodyRows(p, marginBox));
      const marked = (index: number, marker: string) =>
        rows[index]!.filter((r) => r.text.includes(marker));
      expect(marked(0, "(PAGE-AR)").length).toBe(1);
      expect(marked(1, "(PAGE-JA)").length).toBe(1);
      expect(marked(0, "(PAGE-JA)").length + marked(1, "(PAGE-AR)").length).toBe(0);
      // Neither section heading is the last row of its page.
      for (const index of [0, 1]) expect(rows[index]!.at(-1)!.text).not.toMatch(/\(PAGE-(AR|JA)\)/);
      // The chart is drawn (one, with marks) inside the print root.
      expect(facts.charts.length).toBe(1);
      expect(facts.charts[0]!.painted).toBeGreaterThan(0);
      expect(facts.charts[0]!.left).toBeGreaterThanOrEqual(facts.root.left - 1);
      expect(facts.charts[0]!.right).toBeLessThanOrEqual(facts.root.right + 1);
    });

    test("m3-parts: the images are inside the print root, drawn and loaded, with their alt text, the caption is printed in the box", async ({
      page,
    }) => {
      await declareImageSize(page);
      const { pages, facts } = await printSample(page, { sample: "m3-parts", path });
      const marginBox = hasMarginBox(path);
      // The DOM is the only place that sees an image (the PDF reader does not): the figure and the decorative one.
      expect(facts.images.map((i) => [i.alt, i.caption])).toEqual([
        ["A one pixel brand mark", "Figure 1. Brand mark"],
        ["", null],
      ]);
      for (const image of facts.images) {
        expect(image.left).toBeGreaterThanOrEqual(facts.root.left - 1);
        expect(image.right).toBeLessThanOrEqual(facts.root.right + 1);
        // Decoded at print time: what is in the tree really prints.
        expect(image.loaded, `${image.alt}: loaded`).toBe(true);
      }
      // Drawn large enough to be seen (not collapsed to nothing or to a dot).
      expect(imageSizeViolations(facts.images)).toEqual([]);
      // The caption is text: in the PDF, once, inside the content box (checkStructure), on the page of its section.
      const captions = flatRows(pages, marginBox).filter((r) =>
        r.text.includes("Figure 1. Brand mark"),
      );
      expect(captions.length).toBe(1);
      expect(checkStructure(pages, { headings: ["1 Notes", "2 Goals"], marginBox })).toEqual([]);
    });

    test("m3-tables: a row and its expanded detail stay on one page", async ({ page }) => {
      const { pages } = await printSample(page, { sample: "m3-tables", path });
      const rows = flatRows(pages, hasMarginBox(path));
      const details = rows.flatMap((r, i) => (squash(r.text) === "CostStatus" ? [i] : []));
      // "Row detail": 6 rows, each printed as its row, then the detail header and values.
      expect(details.length).toBe(6);
      for (const i of details) {
        expect(rows[i - 1]!.page, `${rows[i - 1]!.text} / ${rows[i]!.text}`).toBe(rows[i]!.page);
        expect(rows[i + 1]!.page, `${rows[i]!.text} / ${rows[i + 1]!.text}`).toBe(rows[i]!.page);
        expect(rows[i + 1]!.text).toMatch(/^\$[\d,]+(ok|late|hold)$/);
        expect(rows[i - 1]!.text).not.toMatch(/^Region/);
      }
      // The grouped table keeps its group headings, group rows and the grand total as rows of the PDF.
      const text = printedText(pages, hasMarginBox(path));
      for (const row of ["east$2,000$700", "eastNorthPlant$1,200$300ok", "Grandtotal$4,250$1,790"])
        expect(text, row).toContain(row);
      expect(
        checkStructure(pages, { headings: ["1 Tables"], marginBox: hasMarginBox(path) }),
      ).toEqual([]);
    });

    // A block title (and its description) is kept with its block (base.css, `data-ds-block-title` on the header,
    // `break-after: avoid`; every combination is in print-keep-with-next.spec.ts, the sweeps are in pages.spec.ts).
    // Before that rule the browser really left
    // the title "Row detail" (a table's title) as the last body row of page 0 of m3-tables. Treated as a heading, the
    // check must find no orphan; the injected-break test of "the check fails on a broken print" keeps the check honest.
    test("m3-tables: the title Row detail is kept with its table, it does not end a page", async ({
      page,
    }) => {
      const { pages } = await printSample(page, { sample: "m3-tables", path });
      expect(
        checkStructure(pages, { headings: ["Row detail"], marginBox: hasMarginBox(path) }),
      ).toEqual([]);
    });

    test("m3-charts: a hidden series is marked (hidden) once, nothing dark is painted", async ({
      page,
    }) => {
      const { pages, facts } = await printSample(page, {
        sample: "m3-charts",
        path,
        query: { hiddenSeries: JSON.stringify({ combo: ["cost"] }), colorScheme: "dark" },
      });
      // The reader does not see the label of a hidden entry (its opacity makes it a Form XObject): the DOM names it.
      expect(facts.hiddenMarks).toBe(1);
      expect(facts.hiddenLegendLabels).toEqual(["Cost"]);
      expect(xTickViolations(facts), "x labels whole and apart").toEqual([]);
      expect(
        printedText(pages, hasMarginBox(path)).split("(hidden)").length - 1,
        "(hidden) in the PDF",
      ).toBe(1);
      expect(darkFills(pages)).toEqual([]);
    });

    test("m3-charts: a series hidden on screen before printing stays hidden in the print", async ({
      page,
    }) => {
      test.skip(path === "direct", "the print tree has no legend button to press");
      const { pages, facts } = await printSample(page, {
        sample: "m3-charts",
        path,
        beforePrint: async (p) => {
          const entry = p
            .locator('[data-distill-block="combo"] [data-distill-legend-item]')
            .filter({ hasText: "Cost" });
          await entry.click();
          await expect(entry).toHaveAttribute("aria-pressed", "false");
        },
      });
      expect(facts.hiddenLegendLabels).toEqual(["Cost"]);
      expect(printedText(pages, hasMarginBox(path)).split("(hidden)").length - 1).toBe(1);
    });
  });
}

test("Ctrl+P: a ref table in a section that was never opened says its rows were not loaded", async ({
  page,
}) => {
  const { pages } = await printSample(page, {
    sample: "m3-collapse-report",
    path: "ctrlp",
    query: { variant: "closed-ref" },
  });
  const text = printedText(pages, false);
  expect(text).toContain(
    squash("The rows of this table were not loaded. Use the print button to print all of them"),
  );
  expect(
    checkStructure(pages, { headings: HEADINGS["m3-collapse-report"], marginBox: false }),
  ).toEqual([]);
});

for (const path of ["button", "direct"] as const satisfies PrintPath[])
  test(`${path}: the same ref table prints its rows, with no "not loaded" text`, async ({
    page,
  }) => {
    const { pages } = await printSample(page, {
      sample: "m3-collapse-report",
      path,
      query: { variant: "closed-ref" },
    });
    const text = printedText(pages, hasMarginBox(path));
    expect(text).not.toContain("werenotloaded");
    expect(text).toContain("MonthSalesCost");
    expect(
      checkStructure(pages, {
        headings: HEADINGS["m3-collapse-report"],
        marginBox: hasMarginBox(path),
      }),
    ).toEqual([]);
  });

test.describe("the check fails on a broken print", () => {
  /** The real direct reading of m3-collapse-report, to break one thing at a time. */
  async function reading(page: Page): Promise<PdfPage[]> {
    return (await printSample(page, { sample: "m3-collapse-report", path: "direct" })).pages;
  }
  const opts = { headings: HEADINGS["m3-collapse-report"] };
  const copy = (pages: PdfPage[]): PdfPage[] => structuredClone(pages);

  test("the untouched reading holds", async ({ page }) => {
    expect(checkStructure(await reading(page), opts)).toEqual([]);
  });

  test("an x label cut by its svg, and two x labels closer than the 5px gap, are reported", () => {
    const whole = {
      svg: { left: 0, right: 702 },
      labels: [] as { left: number; right: number; text: string }[],
    };
    const label = (left: number, right: number, text: string) => ({ left, right, text });
    const facts = (labels: (typeof whole)["labels"]) =>
      ({ xTicks: [{ ...whole, labels }] }) as Parameters<typeof xTickViolations>[0];
    expect(xTickViolations(facts([label(0, 64, "Jan 1"), label(638, 702, "Jun 1")]))).toEqual([]);
    expect(
      xTickViolations(facts([label(0, 64, "Jan 1"), label(641.9, 706.4, "Jun 1")])),
    ).toHaveLength(1);
    expect(
      xTickViolations(facts([label(570, 640, "May 1"), label(638, 702, "Jun 1")])),
    ).toHaveLength(1);
    // 3px apart is closer than the gap; 5px apart is not.
    expect(
      xTickViolations(facts([label(570, 635, "May 1"), label(638, 702, "Jun 1")])),
    ).toHaveLength(1);
    expect(xTickViolations(facts([label(570, 633, "May 1"), label(638, 702, "Jun 1")]))).toEqual(
      [],
    );
  });

  test("a heading left alone at the end of a page", async ({ page }) => {
    const pages = copy(await reading(page));
    const at = pages.findIndex((p) => p.rows.some((r) => squash(r.text) === "2Openbydefault"));
    const heading = pages[at]!.rows.find((r) => squash(r.text) === "2Openbydefault")!;
    // Pushed below every other body row of its page, as a heading that fell to the page end would be.
    heading.top = Math.max(...bodyRows(pages[at]!, true).map((r) => r.top)) + 20;
    const violations = checkStructure(pages, opts);
    expect(violations.map((v) => v.check)).toContain("heading-last");
  });

  test("a heading missing, a heading twice, text outside the box, a page that is not A4", async ({
    page,
  }) => {
    const pages = copy(await reading(page));
    for (const p of pages) p.rows = p.rows.filter((r) => squash(r.text) !== "3Closedbydefault(A)");
    const twice = pages.flatMap((p) => p.rows).find((r) => squash(r.text) === "1Summary")!;
    pages[2]!.rows.push({ ...twice });
    pages[3]!.rows.push({ left: 20, right: 60, top: 500, text: "stray" });
    pages[4]!.width = 600;
    const checks = checkStructure(pages, opts).map((v) => v.check);
    expect(checks).toContain("heading-order");
    expect(checks).toContain("box");
    expect(checks).toContain("page");
  });

  // Finding 1 of the review of b5fbf19: body rows were dropped by position (baseline >= 1090), so text that spilled
  // into the bottom margin was filtered out, not reported. Only the page counter is dropped now: a row below the content box that ends in "n / N".
  test("text in the bottom margin is reported; the page counter there is not", async ({ page }) => {
    const pages = copy(await reading(page));
    // The untouched reading has its counters ("Internal2 / 6" at a baseline of about 1105): no violation.
    expect(
      pages.some((p) => p.rows.some((r) => r.top > 1100 && /\d\s*\/\s*\d/.test(r.text))),
      "the reading has a page counter in the margin",
    ).toBe(true);
    expect(checkStructure(pages, opts)).toEqual([]);
    // A body row of the same page, pushed down into that margin.
    const isHeading = (text: string) => opts.headings.some((h) => squash(h) === squash(text));
    const body = bodyRows(pages[2]!, true).find((r) => !isHeading(r.text))!;
    body.top = 1105;
    expect(checkStructure(pages, opts).map((v) => v.check)).toEqual(["box"]);
  });

  // Re-review of c98c8e7, finding 1: the footer was told apart by the literal classification "Internal", but
  // confidentiality is free text (page-style.ts prints it bottom left, samples/clean/report-cover.json has "Internal use only").
  test("a footer with any classification text is not body text", async ({ page }) => {
    const pages = copy(await reading(page));
    const footers = pages.flatMap((p) =>
      p.rows.filter((r) => r.top > BOX.bottom && /\d\s*\/\s*\d+$/.test(r.text)),
    );
    expect(footers.length, "the reading has a footer on every page").toBe(pages.length - 1);
    for (const f of footers)
      f.text = f.text.replace(/^Internal/, "Internal use only, do not forward ");
    expect(footers[0]!.text).toMatch(/^Internal use only/);
    expect(checkStructure(pages, opts)).toEqual([]);
    // A footer without any classification ("1 / 2") is no different.
    for (const f of footers) f.text = f.text.replace(/^.*?(\d+\s*\/\s*\d+)$/, "$1");
    expect(checkStructure(pages, opts)).toEqual([]);
  });

  // The same thing printed for real: report-cover has the classification "Internal use only".
  for (const path of ["button", "direct"] as const satisfies PrintPath[])
    test(`${path}: the footer of report-cover ("Internal use only", then the counter) is not reported as body text`, async ({
      page,
    }) => {
      const { pages } = await printSample(page, { sample: "report-cover", path });
      const footers = pages.flatMap((p) => p.rows.filter((r) => r.top > BOX.bottom));
      expect(
        footers.map((r) => r.text).some((t) => /^Internal use only\s*\d+\s*\/\s*\d+$/.test(t)),
      ).toBe(true);
      expect(checkStructure(pages, { headings: [], marginBox: true })).toEqual([]);
    });

  // Re-review of c98c8e7, finding 2: a row that only LOOKS like a counter ("1 / 2" in a ratio cell) is body text
  // wherever it is above the bottom margin.
  test("a row that looks like a page counter above the bottom margin is body text", async ({
    page,
  }) => {
    const pages = copy(await reading(page));
    // Outside the content box it is reported (it was dropped before).
    pages[1]!.rows.push({ left: 20, right: 40, top: 500, text: "3 / 4" });
    expect(checkStructure(pages, opts).map((v) => v.check)).toEqual(["box"]);
    // After a heading it makes the heading not the last row (it was dropped, so the heading looked last).
    const lone = copy(await reading(page));
    const at = lone.findIndex((p) => p.rows.some((r) => squash(r.text) === "2Openbydefault"));
    const heading = lone[at]!.rows.find((r) => squash(r.text) === "2Openbydefault")!;
    heading.top = Math.max(...bodyRows(lone[at]!, true).map((r) => r.top)) + 20;
    expect(checkStructure(lone, opts).map((v) => v.check)).toContain("heading-last");
    lone[at]!.rows.push({ left: 60, right: 90, top: heading.top + 5, text: "1 / 2" });
    expect(checkStructure(lone, opts).map((v) => v.check)).not.toContain("heading-last");
  });

  test("the footer is dropped from printedText and flatRows only where the path has margin boxes", async ({
    page,
  }) => {
    const pages = copy(await reading(page));
    expect(printedText(pages, true)).not.toContain("Internal2/6");
    expect(printedText(pages, false)).toContain("Internal2/6");
    expect(flatRows(pages, true).some((r) => r.top > BOX.bottom)).toBe(false);
    expect(flatRows(pages, false).some((r) => r.top > BOX.bottom)).toBe(true);
  });

  test("on a path without margin boxes a row that looks like a page counter is body text", async ({
    page,
  }) => {
    const pages = copy(await reading(page));
    // The real counters sit in the margin too; without margin boxes they would be body text as well, so drop them.
    for (const p of pages) p.rows = p.rows.filter((r) => r.top < 1100);
    expect(checkStructure(pages, { ...opts, marginBox: false })).toEqual([]);
    pages[1]!.rows.push({ left: 44, right: 90, top: 1105, text: "Internal2 / 6" });
    expect(checkStructure(pages, { ...opts, marginBox: false }).map((v) => v.check)).toEqual([
      "box",
    ]);
  });

  // Finding 3: only the left edge of a row was checked, so text running past the right edge went through.
  test("a row that runs past the right edge of the content box is reported", async ({ page }) => {
    const pages = copy(await reading(page));
    const row = pages[1]!.rows.find((r) => r.left < 100 && r.top > 100 && r.top < 900)!;
    expect(checkStructure(pages, opts)).toEqual([]);
    row.right = 820;
    const violations = checkStructure(pages, opts);
    expect(violations.map((v) => v.check)).toEqual(["box"]);
    expect(violations[0]!.detail).toContain("820.0");
  });

  // The tests above break a reading by hand. These print a real page (no sample) to check the reader itself.
  // What a PDF can show of an overflow is limited, measured with Chromium: the body is clipped at the content box
  // (the `re W* n` rectangle at the top of each page's stream) and a glyph is written whole when it STARTS inside
  // the clip, so only a glyph that straddles the edge has a right edge past the box. And a layout that overflows the
  // page sideways is shrunk to fit (everything scales down, the row ends at about 749), which this check cannot see.
  // The overflow below therefore sits in an `overflow: hidden` box, which neither scales the page nor hides the glyph.
  const html = (body: string) => `<!doctype html><style>
    @page { size: A4; margin: 12mm }
    body { margin: 0; font: 16px sans-serif }
    #w { white-space: nowrap }
    #big { display: inline-block; margin-left: 660px; font-size: 80px }
  </style>${body}`;
  const printed = async (page: Page, body: string) => {
    await page.setContent(html(body));
    const dom = await page.evaluate(() => {
      const w = document.querySelector("#w")?.getBoundingClientRect();
      return w ? { left: w.left, right: w.right } : null;
    });
    return { dom, pages: parsePdf(await page.pdf(PDF_OPTIONS)) };
  };
  const MARGIN_12MM = 45.354;

  test("a row's right edge is the DOM's right edge (within the glyph rounding), its left edge the DOM's left", async ({
    page,
  }) => {
    const { dom, pages } = await printed(page, `<p><span id="w">${"A".repeat(20)}</span></p>`);
    const row = pages[0]!.rows.find((r) => r.text.startsWith("AAAA"))!;
    expect(row.left).toBeCloseTo(MARGIN_12MM + dom!.left, 0);
    expect(row.right).toBeGreaterThan(row.left + 150);
    expect(Math.abs(row.right - (MARGIN_12MM + dom!.right))).toBeLessThan(2);
  });

  test("a glyph that starts inside the content box and ends outside it is reported with the right edge", async ({
    page,
  }) => {
    const fits = await printed(page, `<p><span id="w">${"A".repeat(20)}</span></p>`);
    expect(checkStructure(fits.pages, { headings: [], marginBox: false })).toEqual([]);
    const over = await printed(
      page,
      '<div style="width: 706px; overflow: hidden"><span id="big">W</span></div>',
    );
    const violations = checkStructure(over.pages, { headings: [], marginBox: false });
    expect(violations.map((v) => v.check)).toEqual(["box"]);
    const row = over.pages[0]!.rows.find((r) => r.text === "W")!;
    expect(row.left).toBeLessThan(BOX.right);
    expect(row.right).toBeGreaterThan(BOX.right + 20); // the whole glyph, not the part inside the clip
  });

  test("a dark background fill is found", () => {
    const pages: PdfPage[] = [
      {
        width: 595,
        height: 842,
        lines: [],
        rows: [],
        runs: [],
        text: "",
        paints: [
          { kind: "fill", rect: true, colour: [0.02, 0.02, 0.03] },
          { kind: "fill", rect: false, colour: [0.04, 0.04, 0.04] },
          { kind: "fill", rect: true, colour: [0.12, 0.43, 0.92] },
        ],
      },
    ];
    expect(darkFills(pages)).toEqual([{ page: 0, colour: [0.02, 0.02, 0.03] }]);
  });

  test("the dark theme's mid-dark fills are found, the light print's darkest fills are not", () => {
    const fill = (colour: [number, number, number]) => ({
      kind: "fill" as const,
      rect: true,
      colour,
    });
    const pages: PdfPage[] = [
      {
        width: 595,
        height: 842,
        lines: [],
        rows: [],
        runs: [],
        text: "",
        paints: [
          // dark --ds-muted (#262626), a dark blue tone background, a dark card
          fill([0.149, 0.149, 0.149]),
          fill([0.1, 0.16, 0.23]),
          fill([0.2, 0.2, 0.2]),
          // measured in light prints: the red callout bar, the darkest amber and blue series colours
          fill([0.7173, 0.0994, 0.1117]),
          fill([0.555, 0.3301, 0]),
          fill([0, 0.3956, 0.7061]),
        ],
      },
    ];
    expect(darkFills(pages).map((f) => f.colour)).toEqual([
      [0.149, 0.149, 0.149],
      [0.1, 0.16, 0.23],
      [0.2, 0.2, 0.2],
    ]);
  });
});

test.describe("an open edit form on the live screen tree, printed by the CSS alone", () => {
  // `emulateMedia({ media: "print" })` on the screen page: no `beforeprint`, so no print tree. What prints is the
  // screen tree with the form open, and only styles/print/edit.css keeps the form out and shows the block's copy.
  async function openInsightForm(page: Page, variant?: string) {
    await openSample(page, {
      sample: "m3-insight-edit",
      path: "ctrlp",
      query: { editable: "1", ...(variant ? { variant } : {}) },
    });
    const reading = page.getByRole("button", { name: /Reading/ });
    if ((await reading.getAttribute("aria-expanded")) === "false") await reading.click();
    const block = page.locator('[data-distill-block="insight-ai"]');
    await block.locator("[data-distill-edit-button]").click();
    await expect(block.locator("[data-distill-edit-form]")).toBeVisible();
    await page.emulateMedia({ media: "print" });
    return block;
  }

  test("the form is hidden, the block's copy shows, its refs line matches the printed headings", async ({
    page,
  }) => {
    const block = await openInsightForm(page);
    await expect(block.locator("[data-distill-edit-form]")).toBeHidden();
    await expect(page.locator("[data-distill-edit-actions]").first()).toBeHidden();
    const copy = block.locator("[data-distill-edit-print]");
    await expect(copy).toBeVisible();
    await expect(copy).toContainText("Sales rose in every month");
    // The refs target blocks of the first section; the heading printed with that number is "Evidence".
    const refs = squash(await copy.locator("[data-distill-insight-refs]").innerText());
    expect(refs).toMatch(/^Evidence1Salestrend.*1Costtable$/);
    const headings = (await page.locator("h2").allInnerTexts()).map(squash);
    expect(headings[0]).toBe("1Evidence");
  });

  // KNOWN GAP (refs.ts, not part of this task): the copy numbers a target that sits in a section that is still closed.
  // Print by CSS draws no content of a closed section, so m3.md 3.13's rule ("nothing when the target is not printed")
  // should leave the number out. This test states the rule; it fails until refs.ts follows it, and `test.fail`
  // turns that into a pass. When the gap is fixed this test fails: remove `test.fail` then.
  test("a target inside a closed section gets no number in the copy", async ({ page }) => {
    test.fail(true, "refs.ts numbers a target inside a closed collapsible section (known gap)");
    const block = await openInsightForm(page, "closed-evidence");
    const refs = await block
      .locator("[data-distill-edit-print] [data-distill-insight-refs]")
      .innerText();
    expect(refs).not.toMatch(/\d/);
  });
});

test("an image drawn as a dot is reported, a picture of a real size is not", () => {
  const image = (width: number, height: number) => ({
    left: 0,
    right: width,
    height,
    loaded: true,
    alt: "x",
    caption: null,
  });
  expect(imageSizeViolations([image(120, 80), image(16, 16)])).toEqual([]);
  expect(imageSizeViolations([image(1, 1)])).toHaveLength(1);
  expect(imageSizeViolations([image(120, 1), image(1, 80), image(0, 0)])).toHaveLength(3);
});
