// M2 integration: the features work together.
//  - Every clean sample renders in the Playground app (the editor page, not the bare e2e.html page
//    that render.spec.ts sweeps), at each of its width choices in both modes.
//  - Combinations no other spec proves: the file a filtered ref table exports, and the section
//    numbers next to the printed page numbers.
// Proven elsewhere, so not repeated here:
//  - filters × CSV, inline table: table-filters.spec.ts "exports the rows an active filter leaves"
//  - filters × total row: table-filters.spec.ts "hides the total row while a filter is active, …"
//  - filters × print: filters-print.spec.ts 'target="print": …' and "button print: …"
import { expect, test } from "@playwright/test";
import { download } from "../fixtures/download.ts";
import { parsePdf, type PdfPage } from "../fixtures/pdf.ts";
import { e2eUrl, manifest, MODES, WIDTHS } from "../fixtures/samples.ts";

const READY = '[data-distill-root][data-distill-ready="true"]';

test.describe("every clean sample renders in the Playground", () => {
  // Wide enough for the 1280px preview next to the editor.
  test.use({ viewport: { width: 1800, height: 1000 } });

  for (const name of Object.keys(manifest.clean))
    for (const mode of MODES)
      for (const width of WIDTHS)
        test(`clean/${name}, ${mode}, ${width}px: ready without errors`, async ({ page }) => {
          await page.goto(`/?sample=clean/${name}&mode=${mode}&width=${width}`);
          await expect(page.getByTestId("sample-picker")).toHaveValue(`clean/${name}`);
          await expect(page.getByTestId("mode-select")).toHaveValue(mode);
          await expect(page.getByTestId("width-select")).toHaveValue(String(width));
          const root = page.getByTestId("preview").locator("[data-distill-root]");
          await expect(root).toHaveAttribute("data-distill-ready", "true");
          await expect(root).toHaveAttribute("data-distill-errors", "0");
          const box = await root.boundingBox();
          expect(box?.width).toBeLessThanOrEqual(width);
        });
});

test.describe("filters × CSV export", () => {
  test.use({ viewport: { width: 1280, height: 900 }, locale: "en-US" });

  test("the file of a ref table has the rows the active filter leaves", async ({ page }) => {
    // Twelve orders; every fourth one, from the first, is in the North.
    const url = e2eUrl("clean/filters-dashboard", { width: 1280 });
    await page.goto(`${url}&csvExport=1&resolver=filtering`);
    await expect(page.locator(READY)).toBeVisible();
    const table = page.locator('[data-distill-block="orders-table"]');
    await expect(table).toContainText("ORD-2");

    const region = page
      .getByRole("group", { name: "Filters", exact: true })
      .getByRole("button", { name: /^Region/ });
    await region.click();
    await page.getByRole("checkbox", { name: "North", exact: true }).click();
    await page.keyboard.press("Escape");
    await expect(table).not.toContainText("ORD-2");

    const file = await download(page, () =>
      table.getByRole("button", { name: "Export CSV" }).click(),
    );
    const [header, ...lines] = file.bytes.toString("utf8").trimEnd().split("\r\n");
    expect(header).toContain("Order ID");
    expect(lines.map((line) => line.split(",")[0])).toEqual(["ORD-1", "ORD-5", "ORD-9"]);
  });
});

/** The "n / N" page numbers printed on a page. */
const pageNumbers = (page: PdfPage): string[] => page.text.match(/\d+ \/ \d+/g) ?? [];

test.describe("section numbers × page numbers", () => {
  test.use({ viewport: { width: 1000, height: 1200 } });

  test("report-cover: each numbered section is printed on the page its number says", async ({
    page,
  }) => {
    await page.goto(e2eUrl("clean/report-cover", { mode: "report", target: "print" }));
    await expect(page.locator(READY)).toBeVisible();
    const pages = parsePdf(
      await page.pdf({ format: "A4", preferCSSPageSize: true, printBackground: true }),
    );

    // The cover has no number; every later page says its own, counting the cover.
    expect(pages.map(pageNumbers)).toEqual([
      [],
      ["2 / 6"],
      ["3 / 6"],
      ["4 / 6"],
      ["5 / 6"],
      ["6 / 6"],
    ]);

    // A heading is a line of its own: "<section number> <title>". The appendix has `numbered: false`.
    const printedOn = (heading: string) =>
      pages.filter((p) => p.lines.some((line) => line.text === heading)).flatMap(pageNumbers);
    expect(
      ["1 Summary", "2 Revenue", "2.1 Costs", "3 Outlook", "Appendix"].map((heading) => [
        heading,
        printedOn(heading),
      ]),
    ).toEqual([
      ["1 Summary", ["2 / 6"]],
      ["2 Revenue", ["3 / 6"]],
      // After the page break the sample writes inside Revenue.
      ["2.1 Costs", ["4 / 6"]],
      ["3 Outlook", ["5 / 6"]],
      ["Appendix", ["6 / 6"]],
    ]);
  });
});
