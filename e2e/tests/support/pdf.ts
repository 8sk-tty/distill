// Print-structure helpers: what a print of the Distill report must look like, read from the DOM under print
// emulation (`printGeometry`) and from the text extracted from a Chromium PDF (`expect*`; the reader is
// ../../fixtures/pdf.ts). Used by tests/print.spec.ts. `page.pdf()` is Chromium-only, so every caller stays on the
// chromium project.
//
// Fixture ties: `expectReportPdf` and `expectChartsInsideContentBox` are written for the orders / Next sample
// fixtures only: the 70-row orders table (ORD-xxxx rows, 40 printed, 30 omitted, the amount formula, at least 3
// pages) and at least 3 charts (bar, line and the selected area chart). They fail on any other fixture. Making them
// take the fixture values as parameters is left to the M3 print-structure task (docs/design/v1/m3.md, S4).
import { expect, type Page } from "@playwright/test";
import { occurrences, PAGE_STRIDE, type PdfPage } from "../../fixtures/pdf.ts";

const MM = 96 / 25.4;
/** A4 content width: 210mm - 2 x 12mm margins, in CSS px. */
export const CONTENT_PX = 186 * MM;
const ORDER_PRINT_ROWS = 40;
const ORDER_OMITTED = 30;

/** Geometry of the print tree under print emulation (decision 1: charts inside the A4 content box). */
export async function printGeometry(page: Page, rootSelector: string) {
  return page.evaluate((selector) => {
    const root = document.querySelector(selector) as HTMLElement;
    const r = root.getBoundingClientRect();
    return {
      root: { left: r.left, right: r.right, width: r.width },
      charts: [...root.querySelectorAll("svg.recharts-surface")].map((svg) => {
        const b = svg.getBoundingClientRect();
        return {
          left: b.left,
          right: b.right,
          painted: svg.querySelectorAll(
            ".recharts-bar-rectangle, .recharts-line-curve, .recharts-rectangle, path[fill]:not([fill='none']), path[stroke]",
          ).length,
        };
      }),
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    };
  }, rootSelector);
}

const ORDER_ROW = /^ORD-(\d{4})Customer (\d{2})(Starter|Team|Enterprise)([\d,]+)$/;
const orderRows = (pages: PdfPage[]) =>
  pages.flatMap((p, pageIndex) =>
    p.lines.flatMap((line) =>
      ORDER_ROW.test(line.text) ? [{ pageIndex, ...line, match: ORDER_ROW.exec(line.text)! }] : [],
    ),
  );
const HEADER = "Order IDCustomerPlanAmount";

export function expectA4(pages: PdfPage[]) {
  expect(pages.length, "several pages").toBeGreaterThanOrEqual(3);
  for (const [i, p] of pages.entries()) {
    expect(Math.abs(p.width - 595.28), `page ${i} width ${p.width}pt`).toBeLessThan(1);
    expect(Math.abs(p.height - 841.89), `page ${i} height ${p.height}pt`).toBeLessThan(1.5);
  }
}

/** The whole-report assertions shared by the direct and the button PDF. `sorted` = the rows are in ascending amount. */
export function expectReportPdf(pages: PdfPage[], { sorted }: { sorted: boolean }) {
  expectA4(pages);

  // Whole rows: every printed row is one line with all four cells, appears once, and ends inside the content box.
  const rows = orderRows(pages);
  expect(rows, "40 order rows printed (print.maxRows)").toHaveLength(ORDER_PRINT_ROWS);
  expect(
    new Set(rows.map((r) => r.match[1])).size,
    "each row exactly once (none split across pages)",
  ).toBe(ORDER_PRINT_ROWS);
  for (const row of rows) {
    expect(row.y, `${row.text} starts inside page ${row.pageIndex}`).toBeGreaterThan(0);
    expect(
      row.y,
      `${row.text} baseline within the ${PAGE_STRIDE}px content height of page ${row.pageIndex}`,
    ).toBeLessThanOrEqual(PAGE_STRIDE);
  }
  if (sorted) {
    const amounts = rows.map((r) => Number((r.match[4] ?? "").replaceAll(",", "")));
    expect(amounts, "ascending by amount").toEqual([...amounts].sort((a, b) => a - b));
    // The sort applies to the whole data set before the cut: the printed rows are the 40 smallest amounts of all 70.
    const smallest = Array.from({ length: 70 }, (_, i) => 12_000 + ((i * 7919) % 90_000))
      .sort((a, b) => a - b)
      .slice(0, ORDER_PRINT_ROWS);
    expect(amounts, "the 40 smallest amounts, not the first 40 rows sorted").toEqual(smallest);
  } else {
    expect(
      rows.map((r) => r.match[1]),
      "table order",
    ).toEqual(Array.from({ length: ORDER_PRINT_ROWS }, (_, i) => String(i + 1).padStart(4, "0")));
    expect(pages.map((p) => p.text).join("\n")).not.toContain("ORD-0041");
  }

  // Repeated header: the table spans several pages and every one of them starts with the header line.
  const rowPages = [...new Set(rows.map((r) => r.pageIndex))];
  expect(rowPages.length, "the table spans several pages").toBeGreaterThanOrEqual(2);
  for (const pageIndex of rowPages) {
    const page = pages[pageIndex]!;
    const header = page.lines.filter((l) => l.text.startsWith(HEADER)); // the sorted column adds a "↑"
    expect(header, `page ${pageIndex} carries the table header`).toHaveLength(1);
    const first = page.lines.find((l) => ORDER_ROW.test(l.text))!;
    expect(header[0]!.y, `page ${pageIndex}: header above the first row`).toBeLessThan(first.y);
  }
  expect(occurrences(pages, HEADER), "one header per page, none extra").toEqual(rowPages);

  // Truncation line: once, after the last printed row.
  const omitted = occurrences(pages, `${ORDER_OMITTED} more rows`);
  expect(omitted, "the truncation line appears once").toHaveLength(1);
  expect(omitted[0]!, "after the rows").toBeGreaterThanOrEqual(Math.max(...rowPages));
}

const isBlue = ([r, g, b]: [number, number, number]) => b > 0.5 && b - r > 0.3 && b - g > 0.1;
/** Bars are filled rectangles; a line series is a stroked path that is not made of rectangles (legend dots are curve fills). */
const hasBarFill = (page: PdfPage) =>
  page.paints.some((p) => p.kind === "fill" && p.rect && isBlue(p.colour));
const hasLineStroke = (page: PdfPage) =>
  page.paints.some((p) => p.kind === "stroke" && !p.rect && isBlue(p.colour));

/** Each chart kind is evidenced on the page that holds its title: bars by a blue filled rectangle, the line series by
 *  a blue stroked path. Axis labels (dates) are printed on the same pages. */
export function expectChartMarks(pages: PdfPage[], barTitles: string[], lineTitle: string) {
  const barPages = [...new Set(barTitles.flatMap((title) => occurrences(pages, title)))];
  const linePages = [...new Set(occurrences(pages, lineTitle))];
  expect(barPages.length, "bar chart titles are printed").toBeGreaterThanOrEqual(1);
  expect(linePages.length, "line chart title is printed").toBeGreaterThanOrEqual(1);
  for (const i of barPages)
    expect(hasBarFill(pages[i]!), `bar fill colour on page ${i}`).toBe(true);
  for (const i of linePages)
    expect(hasLineStroke(pages[i]!), `line series colour stroked on page ${i}`).toBe(true);
}

/** Decision 1 on the Next paths: every chart box lies inside the A4 content box of the print tree. */
export function expectChartsInsideContentBox(g: Awaited<ReturnType<typeof printGeometry>>) {
  expect(Math.abs(g.root.width - CONTENT_PX), `print tree ${g.root.width}px vs 186mm`).toBeLessThan(
    1,
  );
  expect(g.charts.length, "bar, line and the selected area chart").toBeGreaterThanOrEqual(3);
  for (const [i, c] of g.charts.entries()) {
    expect(c.painted, `chart ${i} painted`).toBeGreaterThan(0);
    expect(c.left, `chart ${i} left`).toBeGreaterThanOrEqual(g.root.left - 0.5);
    expect(c.right, `chart ${i} right`).toBeLessThanOrEqual(g.root.right + 0.5);
  }
  expect(g.scrollWidth, "no horizontal overflow").toBeLessThanOrEqual(g.clientWidth + 0.5);
}
