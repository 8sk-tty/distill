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
