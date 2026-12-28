// Tables on a phone (M3 T4, m3.md 3.11): at the narrow tier a table is a list of cards, with the group headings
// as list items between them and the row detail under its card. samples/clean/m3-tables.json at 390 px.
// The tables with `transform.pick` (late-only) and a cursor (audit-table) are read by e2e/tests/cursor-paging.spec.ts: nothing here reads them.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { SAMPLES_DIR } from "../../fixtures/samples.ts";

test.use({ viewport: { width: 390, height: 844 } });

const DOC_PATH = "/m3-tables-cards.json";

/** The sample's tables become cards on a phone only with `mobile: "cards"`: the sample itself leaves it out. */
function cardsDocument(): unknown {
  const doc = JSON.parse(
    readFileSync(join(SAMPLES_DIR, "clean/m3-tables.json"), "utf8"),
  ) as unknown;
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) node.forEach(visit);
    else if (node !== null && typeof node === "object") {
      const n = node as { id?: string; type?: string; props?: Record<string, unknown> };
      if (n.type === "table" && ["grouped", "formatted", "detailed"].includes(n.id ?? ""))
        n.props = { ...n.props, mobile: "cards" };
      Object.values(node).forEach(visit);
    }
  };
  visit(doc);
  return doc;
}

const block = (page: Page, id: string) => page.locator(`[data-distill-block="${id}"]`);
const toggles = (scope: Locator) => scope.locator("[data-distill-card] button[aria-expanded]");

test.describe("tables as cards at 390 px", () => {
  const errors: string[] = [];

  test.beforeEach(async ({ page }) => {
    errors.length = 0;
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(`console: ${m.text()}`);
    });
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    await page.route(`**${DOC_PATH}`, (route) =>
      route.fulfill({ contentType: "application/json", body: JSON.stringify(cardsDocument()) }),
    );
    await page.goto(`/e2e.html?${new URLSearchParams({ docUrl: DOC_PATH })}`);
    await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-ready", "true");
  });

  test("the page does not scroll sideways and nothing logs an error", async ({ page }) => {
    const scroll = await page.evaluate(() => ({
      inner: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    expect(scroll.inner).toBe(390);
    expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.inner);
    expect(errors).toEqual([]);
  });

  test("a grouped table shows each group's value and subtotals as a heading between its cards", async ({
    page,
  }) => {
    const grouped = block(page, "grouped");
    await expect(grouped.locator("[data-distill-card]").first()).toBeVisible();
    const headings = grouped.locator("[data-distill-group-heading]");
    await expect(headings.locator("> div")).toHaveText(["east", "north", "south", "west"]);
    // The subtotals the document wrote, one line per column that has them.
    for (const [i, lines] of [
      ["Sales$2,000", "Cost$700"],
      ["Sales$600", "Cost$150"],
      ["Sales$300", "Cost$310"],
      ["Sales$1,350", "Cost$630"],
    ].entries())
      await expect(headings.nth(i).locator("dl > *")).toHaveText(lines);
    // Headings and cards are siblings of one list, in order: the first thing in the list is a heading.
    const first = await grouped
      .locator("ul")
      .first()
      .evaluate((ul) => ul.firstElementChild?.hasAttribute("data-distill-group-heading"));
    expect(first).toBe(true);
    // A heading is not a card.
    await expect(headings.first()).not.toHaveAttribute("data-distill-card", /.*/);
  });

  test("a card's button opens its detail under the card; the tap target is 44 px", async ({
    page,
  }) => {
    const detailed = block(page, "detailed");
    const buttons = toggles(detailed);
    await expect(buttons).toHaveCount(6);
    const first = buttons.first();
    const box = await first.boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);

    await first.click();
    await expect(first).toHaveAttribute("aria-expanded", "true");
    const controls = (await first.getAttribute("aria-controls"))!;
    const detail = page.locator(`[id="${controls}"]`);
    await expect(detail).toHaveAttribute("data-distill-row-detail", "");
    await expect(detail.locator("dt")).toHaveText(["Cost", "Status"]);
    await expect(detail.locator("dd")).toHaveText(["$300", "ok"]);
    // The detail is the list item right after its card.
    const after = await first.evaluate(
      (b) => b.closest("[data-distill-card]")?.nextElementSibling?.id,
    );
    expect(after).toBe(controls);

    // One row at a time: opening another closes this one.
    await buttons.nth(1).click();
    await expect(buttons.nth(1)).toHaveAttribute("aria-expanded", "true");
    await expect(first).toHaveAttribute("aria-expanded", "false");
    await expect(detail).toHaveCount(0);
  });

  test("the detail of the last card leaves no gap under it, as the last card does not", async ({
    page,
  }) => {
    const buttons = toggles(block(page, "detailed"));
    const last = buttons.last();
    const gapOf = (selector: string) =>
      last.evaluate((button, sel) => {
        const el = sel === "card" ? button.closest("[data-distill-card]") : null;
        const target = el ?? document.getElementById(button.getAttribute("aria-controls") ?? "");
        return target ? getComputedStyle(target).marginBottom : "missing";
      }, selector);
    // Closed: the last card has no gap (the baseline the open detail must match).
    expect(await gapOf("card")).toBe("0px");
    await last.click();
    await expect(last).toHaveAttribute("aria-expanded", "true");
    // Open: the card's gap moved under its detail, which is now the last entry, so there is none.
    expect(await gapOf("detail")).toBe("0px");
  });

  test("axe finds nothing on the cards, closed and with a detail open", async ({ page }) => {
    for (const id of ["grouped", "formatted", "detailed"]) {
      const scope = block(page, id);
      const run = () =>
        new AxeBuilder({ page })
          .include(`[data-distill-block="${id}"]`)
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
      expect((await run()).violations, `${id} closed`).toEqual([]);
      const button = toggles(scope).first();
      if ((await button.count()) > 0) {
        await button.click();
        await expect(button).toHaveAttribute("aria-expanded", "true");
        expect((await run()).violations, `${id} open`).toEqual([]);
      }
    }
  });
});
