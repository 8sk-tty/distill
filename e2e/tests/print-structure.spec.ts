// M3 print structure (m3.md section 5, S4 / X1): the same M3 sample is printed through each of the three print paths
// (print button, `target="print"`, Ctrl+P = `beforeprint` on the screen tree) and the PDF is checked for the same
// structure: A4 pages, text inside the content box, section headings (numbers and order as the screen shows them,
// never the last row of a page), no edit UI, closed content printed, nothing dark painted, "(hidden)" on a hidden
// legend entry. The reader and its limits: ../fixtures/pdf.ts, ../spike-s4.md. `page.pdf()` is Chromium-only, so
// nothing here carries `@cross-browser`.
//
// Samples (samples/clean, the e2e print page renders them by name although the manifest marks them pending):
//   m3-collapse-report  1 Summary, 2 Open by default, 3 / 4 / 5 closed sections, a page break
//   m3-insight-edit     1 Evidence (chart + table), 2 Reading (a closed section: insights, callout)
//   m3-charts           the combo chart with its legend; `hiddenSeries` hides its "cost" series
//   m3-tables           rowDetail with `print: "expanded"`
// The page also builds cases no sample holds (`variant=`, apps/playground/src/e2e-print/m3-sample.tsx).
//
// Margin boxes: the cover and "Internal n / N" exist on `button` and `direct` only; Ctrl+P prints the host's page
// (ADR 0002). The version banner ("This document needs Distill 0.3.0 or later") is not content (bodyRows skips it).
import { expect, test, type Page } from "@playwright/test";
import { CONTENT_PX } from "./support/pdf.ts";
import {
  PRINT_PATHS,
  bodyRows,
  checkStructure,
  darkFills,
  flatRows,
  openSample,
  printSample,
  printedText,
  type PrintPath,
} from "../fixtures/print-structure.ts";
import type { PdfPage } from "../fixtures/pdf.ts";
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

for (const path of PRINT_PATHS) {
  test.describe(`print path: ${path}`, () => {
    test("m3-collapse-report: A4 pages, text in the content box, headings in order and never last, closed text printed, no toggle", async ({
      page,
    }) => {
      const { pages, facts } = await printSample(page, { sample: "m3-collapse-report", path });
      // Cover on page 0 for button / direct: 6 pages; Ctrl+P prints the report alone: 5 (the page break before-appendix).
      expect(pages.length).toBe(path === "ctrlp" ? 5 : 6);
      expect(checkStructure(pages, { headings: HEADINGS["m3-collapse-report"] })).toEqual([]);
      // The print tree draws the same headings as the PDF shows.
      expect(facts.headings.map(squash)).toEqual(HEADINGS["m3-collapse-report"].map(squash));
      // Closed sections are printed: their text and the table in them.
      const text = printedText(pages);
      for (const marker of ["CLOSED-A-MARKER", "CLOSED-B-MARKER", "SOLO-MARKER"])
        expect(text, marker).toContain(marker);
      expect(text).toContain("MonthSalesCost");
      expect(text).toContain("Jan1,2026$120$80");
      // No collapse button in the tree, none of its words in the PDF.
      expect(facts.toggles).toBe(0);
      expect(flatRows(pages).filter((r) => /^(Collapse|Expand)\b/.test(r.text))).toEqual([]);
      // Page-break block: "4 Closed by default (B)" opens a page (break before the appendix).
      const rows = flatRows(pages);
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
      expect(checkStructure(pages, { headings: HEADINGS["m3-collapse-report"] })).toEqual([]);
      expect(facts.charts.length, "the chart of the closed section is in the print tree").toBe(1);
      const chart = facts.charts[0]!;
      expect(chart.painted).toBeGreaterThan(0);
      expect(chart.left).toBeGreaterThanOrEqual(facts.root.left - 0.5);
      expect(chart.right).toBeLessThanOrEqual(facts.root.right + 0.5);
      expect(chart.right - chart.left).toBeLessThanOrEqual(CONTENT_PX + 0.5);
      // In the PDF: a blue bar on the page that holds the heading of the section, and no toggle.
      const heading = flatRows(pages).find((r) => squash(r.text) === squash("2 Open by default"))!;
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
      expect(checkStructure(pages, { headings: HEADINGS["m3-insight-edit"] })).toEqual([]);
      expect(facts.headings.map(squash)).toEqual(HEADINGS["m3-insight-edit"].map(squash));
      // No 「編集」/「保存」 in the print tree, none of the words in the PDF (the samples' own text has no such word).
      expect(facts.editUi).toBe(0);
      expect(flatRows(pages).filter((r) => EDIT_WORDS.test(r.text))).toEqual([]);
      expect(facts.toggles).toBe(0);
      const text = printedText(pages);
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

    test("m3-tables: a row and its expanded detail stay on one page", async ({ page }) => {
      const { pages } = await printSample(page, { sample: "m3-tables", path });
      const rows = flatRows(pages);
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
      const text = printedText(pages);
      for (const row of ["east$2,000$700", "eastNorthPlant$1,200$300ok", "Grandtotal$4,250$1,790"])
        expect(text, row).toContain(row);
      expect(checkStructure(pages, { headings: ["1 Tables"] })).toEqual([]);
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
      expect(printedText(pages).split("(hidden)").length - 1, "(hidden) in the PDF").toBe(1);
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
      expect(printedText(pages).split("(hidden)").length - 1).toBe(1);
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
  const text = printedText(pages);
  expect(text).toContain(
    squash("The rows of this table were not loaded. Use the print button to print all of them"),
  );
  expect(checkStructure(pages, { headings: HEADINGS["m3-collapse-report"] })).toEqual([]);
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
    const text = printedText(pages);
    expect(text).not.toContain("werenotloaded");
    expect(text).toContain("MonthSalesCost");
    expect(checkStructure(pages, { headings: HEADINGS["m3-collapse-report"] })).toEqual([]);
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

  test("a heading left alone at the end of a page", async ({ page }) => {
    const pages = copy(await reading(page));
    const at = pages.findIndex((p) => p.rows.some((r) => squash(r.text) === "2Openbydefault"));
    const heading = pages[at]!.rows.find((r) => squash(r.text) === "2Openbydefault")!;
    // Pushed below every other body row of its page, as a heading that fell to the page end would be.
    heading.top = Math.max(...bodyRows(pages[at]!).map((r) => r.top)) + 20;
    const violations = checkStructure(pages, opts);
    expect(violations.map((v) => v.check)).toContain("heading-last");
  });

  // Not an injected break: the browser really leaves the title "Row detail" (a table's title, which base.css does not keep
  // with its table) as the last body row of page 0 of m3-tables. Treated as a heading, the check must see it.
  test("a real orphan: m3-tables leaves the title Row detail at the end of a page", async ({
    page,
  }) => {
    const { pages } = await printSample(page, { sample: "m3-tables", path: "direct" });
    const violations = checkStructure(pages, { headings: ["Row detail"] });
    expect(violations.map((v) => v.check)).toEqual(["heading-last"]);
  });

  test("a heading missing, a heading twice, text outside the box, a page that is not A4", async ({
    page,
  }) => {
    const pages = copy(await reading(page));
    for (const p of pages) p.rows = p.rows.filter((r) => squash(r.text) !== "3Closedbydefault(A)");
    const twice = pages[0]!.rows.find((r) => squash(r.text) === "1Summary")!;
    pages[2]!.rows.push({ ...twice });
    pages[3]!.rows.push({ left: 20, top: 500, text: "stray" });
    pages[4]!.width = 600;
    const checks = checkStructure(pages, opts).map((v) => v.check);
    expect(checks).toContain("heading-order");
    expect(checks).toContain("box");
    expect(checks).toContain("page");
  });

  test("a dark background fill is found", () => {
    const pages: PdfPage[] = [
      {
        width: 595,
        height: 842,
        lines: [],
        rows: [],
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
