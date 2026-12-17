// M3 T5 e2e: collapsible sections (m3.md 3.12) and the S2 spike (a chart / a virtual table that mounts when its
// section opens; the Ctrl+P print tree). Document: samples/clean/m3-collapse-report.json.
//   summary (not collapsible)
//   faq-open      open by default, accordion group "details", holds a chart
//   faq-closed-a  closed, group "details", holds a text and a ref table
//   before-appendix (page break)
//   faq-closed-b  closed, group "details"
//   solo-closed   closed, no group
import { expect, test, type Page } from "@playwright/test";
import { parsePdf } from "../fixtures/pdf.ts";
import { e2eUrl } from "../fixtures/samples.ts";

const SAMPLE = "clean/m3-collapse-report";
const ROOT = "[data-distill-root]";
const block = (page: Page, id: string) => page.locator(`[data-distill-block="${id}"]`);
const toggle = (page: Page, title: RegExp) => page.getByRole("button", { name: title });

async function open(page: Page, options: Parameters<typeof e2eUrl>[1] = {}) {
  await page.goto(e2eUrl(SAMPLE, { mode: "report", width: 1000, ...options }));
  await expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true");
}

/** The drawn width of the chart in `id`, 0 when there is none. */
const chartWidth = (page: Page, id: string) =>
  page.evaluate((blockId) => {
    const svg = document.querySelector(`[data-distill-block="${blockId}"] svg.recharts-surface`);
    return svg ? svg.getBoundingClientRect().width : 0;
  }, id);

test.describe("collapsible sections on screen", () => {
  test("the buttons start as the document says and are at least 44px tall", async ({ page }) => {
    await open(page);
    const buttons = page.locator("h2 > button[aria-expanded]");
    await expect(buttons).toHaveCount(4);
    await expect(toggle(page, /Open by default/).first()).toBeVisible();
    for (const handle of await buttons.elementHandles()) {
      const box = await handle.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    await expect(block(page, "faq-open-chart")).toHaveCount(1);
    await expect(block(page, "closed-a-text")).toHaveCount(0);
    await expect(block(page, "closed-b-text")).toHaveCount(0);
    await expect(block(page, "solo-text")).toHaveCount(0);
  });

  test("a closed section keeps its number; opening one closes its accordion siblings only", async ({
    page,
  }) => {
    await open(page);
    const headings = await page.locator("h2").allTextContents();
    // Numbers 1-4 are given although two of the sections are closed; the section that is not `numbered` has none.
    expect(headings[0]).toContain("1 Summary");
    expect(headings[3]).toContain("4 Closed by default (B)");

    const closedA = page.locator("h2 > button[aria-expanded]").nth(1);
    await closedA.click();
    await expect(closedA).toHaveAttribute("aria-expanded", "true");
    await expect(block(page, "closed-a-text")).toHaveCount(1);
    await expect(block(page, "faq-open-chart")).toHaveCount(0);

    // A section outside the group opens without closing the group's open member.
    await page.locator("h2 > button[aria-expanded]").nth(3).click();
    await expect(block(page, "solo-text")).toHaveCount(1);
    await expect(block(page, "closed-a-text")).toHaveCount(1);
    // The numbers and titles did not move (only the open / closed glyph in front of the button text changes).
    const text = async () =>
      (await page.locator("h2").allTextContents()).map((t) => t.replace(/^\W/u, ""));
    expect(await text()).toEqual(headings.map((t) => t.replace(/^\W/u, "")));
  });

  test("S2: a chart that mounts when its section reopens has a width, and a table draws its rows", async ({
    page,
  }) => {
    // Recharts warns "The width(0) and height(0) of chart should be greater than 0" when it mounts into a zero box:
    // it would show a transient zero width right after the click, which the polling below could hide.
    const zeroSize: string[] = [];
    page.on("console", (m) => {
      if (/width\(0\)|height\(0\)/.test(m.text())) zeroSize.push(m.text());
    });
    await open(page);
    expect(await chartWidth(page, "faq-open-chart")).toBeGreaterThan(0);

    const buttons = page.locator("h2 > button[aria-expanded]");
    await buttons.nth(1).click(); // closes faq-open, opens faq-closed-a (the table)
    await expect(block(page, "faq-open-chart")).toHaveCount(0);
    await expect(block(page, "closed-a-table").locator("tbody tr").first()).toBeVisible();

    await buttons.nth(0).click(); // closes faq-closed-a, reopens faq-open (the chart mounts again)
    await expect(block(page, "faq-open-chart").locator("svg.recharts-surface")).toBeVisible();
    await expect
      .poll(() => chartWidth(page, "faq-open-chart"), { message: "reopened chart width" })
      .toBeGreaterThan(100);
    await expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true");
    expect(zeroSize, "no zero-size chart warning while reopening").toEqual([]);
  });

  test("a state that opens a closed section from the start draws it", async ({ page }) => {
    await open(page, { openSections: { "faq-closed-b": true } });
    await expect(block(page, "closed-b-text")).toHaveCount(1);
    await expect(block(page, "faq-open-chart")).toHaveCount(0);
  });
});

test.describe("print: every section is open and has no button", () => {
  test("direct target=print", async ({ page }) => {
    await open(page, { target: "print" });
    for (const id of [
      "faq-open-chart",
      "closed-a-text",
      "closed-a-table",
      "closed-b-text",
      "solo-text",
    ])
      await expect(block(page, id)).toHaveCount(1);
    await expect(page.locator("button[aria-expanded]")).toHaveCount(0);
    expect(await chartWidth(page, "faq-open-chart")).toBeGreaterThan(0);
  });

  test("Ctrl+P: the snapshot opens every section, and the chart in it has a width at beforeprint", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      (window as unknown as { __bp: unknown[] }).__bp = [];
    });
    await open(page);
    await page.evaluate(() => {
      window.addEventListener("beforeprint", () => {
        const w = window as unknown as { __bp: unknown[] };
        const svg = document.querySelector(
          '[data-distill-block="faq-open-chart"] svg.recharts-surface',
        );
        w.__bp.push({
          targets: [...document.querySelectorAll(".ds-root")].map((r) =>
            r.getAttribute("data-distill-target"),
          ),
          buttons: document.querySelectorAll("button[aria-expanded]").length,
          closedB: document.querySelectorAll('[data-distill-block="closed-b-text"]').length,
          chartWidth: svg ? svg.getBoundingClientRect().width : 0,
        });
      });
    });
    // `page.pdf()` fires beforeprint / afterprint by itself (see print.spec.ts).
    const pages = parsePdf(
      await page.pdf({ format: "A4", preferCSSPageSize: true, printBackground: true }),
    );
    const log = await page.evaluate(() => (window as unknown as { __bp: unknown[] }).__bp);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ buttons: 0, closedB: 1 });
    expect((log[0] as { chartWidth: number }).chartWidth).toBeGreaterThan(0);
    const text = pages.map((p) => p.text).join("\n");
    expect(text).toContain("Closed by default (B)");
    // On screen again after the print (afterprint restores the screen tree).
    await expect(block(page, "closed-b-text")).toHaveCount(0);
    await expect(page.locator("button[aria-expanded]")).toHaveCount(4);
  });
});
