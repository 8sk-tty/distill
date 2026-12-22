// Row detail of the table (M3 T4, m3.md 3.11) in a real browser: the keyboard, axe on the grouped / formatted /
// detailed tables of samples/clean/m3-tables.json, the print variant, and the S3 spike (an open row on a ref
// table keeps its place while pages load around it).
// The tables with `transform.pick` (late-only) and a cursor (audit-table) are read by e2e/tests/cursor-paging.spec.ts: nothing here reads them.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { e2eUrl, SAMPLES_DIR } from "../fixtures/samples.ts";

const SAMPLE = "clean/m3-tables";
const DOC_PATH = "/ref-detail-doc.json";
const PLAIN_PATH = "/grouped-plain-doc.json";
const ROW_HEIGHT_PX = 36;

const block = (page: Page, id: string) => page.locator(`[data-distill-block="${id}"]`);
const ready = (page: Page) =>
  expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-ready", "true");
const toggles = (scope: Locator) => scope.locator("tbody button[aria-expanded]");
/** The toggle of one data row (0-based) of a virtual table. `aria-rowindex` is 1-based and the header is row 1. */
const toggleOfRow = (scope: Locator, row: number) =>
  scope.locator(`tbody tr[aria-rowindex="${row + 2}"] button[aria-expanded]`);
/** The row each S3 test opens: the 5th from the top of its window. */
const OPEN_OFFSET = 4;

test.describe("row detail on a table (screen)", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(e2eUrl(SAMPLE));
    await ready(page);
  });

  test("a row's button opens and closes its detail with Enter and Space, and keeps the focus", async ({
    page,
  }) => {
    const detailed = block(page, "detailed");
    const first = toggles(detailed).first();
    await expect(first).toHaveAttribute("aria-expanded", "false");
    await expect(detailed.locator("[data-distill-row-detail]")).toHaveCount(0);

    await first.focus();
    await page.keyboard.press("Enter");
    await expect(first).toHaveAttribute("aria-expanded", "true");
    await expect(first).toBeFocused();
    const detail = detailed.locator("[data-distill-row-detail]");
    await expect(detail).toHaveCount(1);
    // The detail holds the `rowDetail.columns` (cost, status) of the first row, as name: value pairs.
    await expect(detail.locator("dt")).toHaveText(["Cost", "Status"]);
    await expect(detail.locator("dd")).toHaveText(["$300", "ok"]);

    // `aria-controls` names the detail row.
    const controls = await first.getAttribute("aria-controls");
    expect(controls).toBeTruthy();
    await expect(page.locator(`[id="${controls}"]`)).toHaveAttribute("data-distill-row-detail", "");

    await page.keyboard.press("Space");
    await expect(first).toHaveAttribute("aria-expanded", "false");
    await expect(first).toBeFocused();
    await expect(detail).toHaveCount(0);
  });

  test("Tab reaches each row's button in turn, and one open detail does not move the others' order", async ({
    page,
  }) => {
    const detailed = block(page, "detailed");
    const buttons = toggles(detailed);
    await expect(buttons).toHaveCount(6);
    await buttons.nth(0).focus();
    await page.keyboard.press("Tab");
    await expect(buttons.nth(1)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(buttons.nth(1)).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Tab");
    await expect(buttons.nth(2)).toBeFocused();
  });

  test("a row's button is 44 px wide and as tall as its row: no two buttons overlap", async ({
    page,
  }) => {
    const detailed = block(page, "detailed");
    const first = await toggles(detailed).nth(0).boundingBox();
    const second = await toggles(detailed).nth(1).boundingBox();
    expect(first?.width).toBeGreaterThanOrEqual(44);
    expect(first?.height).toBeLessThanOrEqual(ROW_HEIGHT_PX);
    expect(first?.height).toBeGreaterThanOrEqual(24);
    // the next row's button starts where this one ends (a tap near the edge cannot open the neighbour)
    expect(second!.y).toBeGreaterThanOrEqual(first!.y + first!.height - 0.5);
  });

  for (const id of ["grouped", "formatted", "detailed"]) {
    test(`axe finds nothing on the ${id} table, closed and with a detail open`, async ({
      page,
    }) => {
      const scope = block(page, id);
      const run = () =>
        new AxeBuilder({ page })
          .include(`[data-distill-block="${id}"]`)
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
      expect((await run()).violations).toEqual([]);
      const first = toggles(scope).first();
      if (await first.count()) {
        await first.click();
        await expect(first).toHaveAttribute("aria-expanded", "true");
        expect((await run()).violations).toEqual([]);
      }
    });
  }

  test("a group heading without a subtotal stays in view while the table scrolls sideways", async ({
    page,
  }) => {
    // The sample gives every group a subtotal: serve it without them, so each heading is one cell.
    const doc = JSON.parse(readFileSync(join(SAMPLES_DIR, `${SAMPLE}.json`), "utf8")) as unknown;
    const visit = (node: unknown): void => {
      if (Array.isArray(node)) node.forEach(visit);
      else if (node !== null && typeof node === "object") {
        const n = node as { id?: string; props?: { groupBy?: { subtotals?: unknown } } };
        if (n.id === "grouped" && n.props?.groupBy) delete n.props.groupBy.subtotals;
        Object.values(node).forEach(visit);
      }
    };
    visit(doc);
    await page.route(`**${PLAIN_PATH}`, (route) =>
      route.fulfill({ contentType: "application/json", body: JSON.stringify(doc) }),
    );
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(`/e2e.html?${new URLSearchParams({ docUrl: PLAIN_PATH })}`);
    await ready(page);
    const text = block(page, "grouped").locator("tr[data-distill-group-heading] th > span").first();
    await expect(text).toBeVisible();
    // The inline span must not make the heading taller than the virtualizer's estimate (a 37 px row drifts every
    // offset below it, as S3 found for the toggle).
    const heights = await block(page, "grouped")
      .locator("tr[data-distill-group-heading]")
      .evaluateAll((rows) => rows.map((r) => r.getBoundingClientRect().height));
    expect(heights.length).toBeGreaterThan(1);
    expect(new Set(heights)).toEqual(new Set([ROW_HEIGHT_PX]));
    // The nearest ancestor that scrolls sideways, scrolled to its end.
    const offset = await text.evaluate((el) => {
      let scroller: HTMLElement | null = el.parentElement;
      while (scroller && scroller.scrollWidth <= scroller.clientWidth + 1) {
        scroller = scroller.parentElement;
      }
      if (!scroller) return null;
      scroller.scrollLeft = scroller.scrollWidth - scroller.clientWidth;
      return {
        scrolled: scroller.scrollLeft,
        left: el.getBoundingClientRect().left - scroller.getBoundingClientRect().left,
      };
    });
    expect(offset, "the table scrolls sideways at 360 px").not.toBeNull();
    expect(offset!.scrolled).toBeGreaterThan(0);
    // `insetInlineStart: 12`: it follows the scroll instead of leaving with the cell.
    expect(offset!.left).toBeGreaterThanOrEqual(0);
    expect(offset!.left).toBeLessThan(40);
  });

  test("a group heading is a row header of its group (th scope=rowgroup)", async ({ page }) => {
    const headings = block(page, "grouped").locator("tr[data-distill-group-heading]");
    await expect(headings).toHaveCount(4);
    await expect(headings.locator("th[scope='rowgroup']")).toHaveText([
      "east",
      "north",
      "south",
      "west",
    ]);
    // The subtotal of `east` is the document's own number.
    await expect(headings.first().locator("td").nth(1)).toContainText("$2,000");
  });
});

test.describe("row detail in print", () => {
  test("print: expanded draws every row with its detail and no buttons; each row and detail stay on one page", async ({
    page,
  }) => {
    await page.goto(e2eUrl(SAMPLE, { target: "print" }));
    await ready(page);
    const detailed = block(page, "detailed");
    await expect(detailed.locator("[data-distill-row-detail]")).toHaveCount(6);
    await expect(toggles(detailed)).toHaveCount(0);
    const bodies = detailed.locator("tbody");
    await expect(bodies).toHaveCount(6);
    await expect(bodies.first()).toHaveClass(/break-inside-avoid/);
  });
});

// S3 (m3.md 3.11): is an expanded row's place stable while pages load around it? The detail is measured
// inline (the virtualizer's `measureElement`), the rows around it are a fixed 36 px whether loaded or still a
// skeleton, so the answer should be yes. Each case opens a row, moves the window away so that the pages next
// to the open row load (or unload), comes back, and compares the detail row's offset in the scroller's content.
const S3_CASES = [
  // The open row is on page 0; the window moves to page 2 (the open row's page stays: kept pages are the
  // window's page +- 2), so the pages below it load.
  { name: "below", openAtRow: 0, awayRow: 250 },
  // The open row is on page 3; the window moves to page 1 (page 3 stays), so the pages above it load.
  { name: "above", openAtRow: 350, awayRow: 150 },
];

/** The ref table of samples/clean/ref-table.json with a row detail, in a wide window. */
async function openRefTable(page: Page) {
  const doc = JSON.parse(readFileSync(join(SAMPLES_DIR, "clean/ref-table.json"), "utf8")) as {
    root: { children: { props: Record<string, unknown> }[] };
  };
  doc.root.children[0]!.props.rowDetail = { columns: ["customer", "plan"] };
  await page.route(`**${DOC_PATH}`, (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify(doc) }),
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/e2e.html?${new URLSearchParams({ docUrl: DOC_PATH })}`);
  await ready(page);
  const scroller = page.locator("[data-distill-table-scroller]").first();
  return {
    scroller,
    scrollTo: (row: number) =>
      scroller.evaluate((el, y) => (el.scrollTop = y), row * ROW_HEIGHT_PX),
    // A row's button exists only once the row is loaded. The wait names the row: right after a scroll, the rows of
    // the previous window are still drawn, so "some button is visible" says nothing about the new window.
    windowLoaded: (top: number) => expect(toggleOfRow(scroller, top + OPEN_OFFSET)).toBeVisible(),
  };
}

test.describe("S3: an open row on a ref table", () => {
  test("the toggle does not make rows taller than the density's row height", async ({ page }) => {
    // A 37px row against the virtualizer's 36px estimate drifts every offset below it (found by S3).
    const { scroller, windowLoaded } = await openRefTable(page);
    await windowLoaded(0);
    const heights = await scroller.evaluate((el) =>
      [...el.querySelectorAll("tbody tr[aria-rowindex]")].map(
        (r) => r.getBoundingClientRect().height,
      ),
    );
    expect(heights.length).toBeGreaterThan(5);
    expect(new Set(heights)).toEqual(new Set([ROW_HEIGHT_PX]));
  });

  for (const c of S3_CASES) {
    test(`keeps its place while pages load ${c.name} it`, async ({ page }, testInfo) => {
      const { scroller, scrollTo, windowLoaded } = await openRefTable(page);
      await scrollTo(c.openAtRow);
      await windowLoaded(c.openAtRow);
      // The button is found once and then by its id: the rendered window shifts as pages arrive.
      const target = toggleOfRow(scroller, c.openAtRow + OPEN_OFFSET);
      const detailId = (await target.getAttribute("aria-controls"))!;
      const button = scroller.locator(`button[aria-controls="${detailId}"]`);
      await button.click();
      await expect(button).toHaveAttribute("aria-expanded", "true");
      const detail = page.locator(`[id="${detailId}"]`);
      await expect(detail).toBeVisible();

      // The offset from the top of the scroller's content: independent of the scroll position.
      const contentY = () =>
        detail.evaluate((el) => {
          const s = el.closest("[data-distill-table-scroller]") as HTMLElement;
          return el.getBoundingClientRect().top - s.getBoundingClientRect().top + s.scrollTop;
        });
      const heightOf = () => detail.evaluate((el) => el.getBoundingClientRect().height);
      const before = await contentY();
      const heightBefore = await heightOf();

      await scrollTo(c.awayRow);
      await expect(detail).toHaveCount(0); // out of the rendered window
      await windowLoaded(c.awayRow); // the pages around the open row are loaded or loading now
      await scrollTo(c.openAtRow);
      await expect(detail).toBeVisible();
      await expect(button).toHaveAttribute("aria-expanded", "true");
      const after = await contentY();
      const heightAfter = await heightOf();

      const note = `${c.name}: detail content-Y before=${before} after=${after}; height before=${heightBefore} after=${heightAfter}`;
      testInfo.annotations.push({ type: "S3", description: note });
      console.log(`S3 ${note}`);
      // The rows around it are fixed-height, so nothing may push the open row: it lands where it was.
      expect(Math.abs(after - before)).toBeLessThanOrEqual(1);
      expect(Math.abs(heightAfter - heightBefore)).toBeLessThanOrEqual(1);
    });
  }

  test("closes when its page is evicted: coming back shows the row closed (m3.md 3.11)", async ({
    page,
  }) => {
    const { scroller, scrollTo, windowLoaded } = await openRefTable(page);
    await windowLoaded(0);
    const detailId = (await toggleOfRow(scroller, OPEN_OFFSET).getAttribute("aria-controls"))!;
    const button = scroller.locator(`button[aria-controls="${detailId}"]`);
    await button.click();
    await expect(button).toHaveAttribute("aria-expanded", "true");

    await scrollTo(800); // page 8: page 0 is out of the kept pages
    await expect(page.locator(`[id="${detailId}"]`)).toHaveCount(0);
    await windowLoaded(800);
    await scrollTo(0);
    await windowLoaded(0);
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(scroller.locator("[data-distill-row-detail]")).toHaveCount(0);
  });
});
