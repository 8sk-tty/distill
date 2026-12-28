// M10 (docs/design/v1/m10-rc3.md): `limits.maxSlides` stops the deck, and the reader is told so on
// screen and on paper, in a real browser. The page is e2e/fixtures/limits/page.js, as in m9-limits.
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { parsePdf } from "../fixtures/pdf.ts";

const ROOT = "[data-distill-root]";
const READY = `${ROOT}[data-distill-ready="true"]`;
const SLIDE = "[data-distill-slide]";
const NOTICE = '[data-distill-notice="slidesTruncated"]';
const PAGE_PATH = "/e2e-fixtures/limits.html";
const DOC_PATH = "/e2e-fixtures/limits.json";
const SCRIPT = `/@fs${join(import.meta.dirname, "../fixtures/limits/page.js")}`;

const TEXT = "Too many slides. Slides shown, from the first: 2";

const doc = {
  version: "1",
  meta: { title: "Slide limit", locale: "en-US" },
  datasets: {},
  root: {
    id: "root",
    type: "grid",
    children: [1, 2, 3].map((i) => ({
      id: `s${i}`,
      type: "section",
      title: `Section ${i}`,
      children: [{ id: `m${i}`, type: "markdown", props: { content: `Body ${i}` } }],
    })),
  },
};

async function open(page: Page, query: Record<string, string> = {}): Promise<void> {
  // a playground page with its script swapped, as m9-limits does
  await page.route(`**${PAGE_PATH}*`, async (route) => {
    const url = new URL("/slides-gaps.html", route.request().url()).href;
    const response = await route.fetch({ url });
    const body = (await response.text()).replace("/src/e2e/slides-gaps.tsx", SCRIPT);
    await route.fulfill({ response, body });
  });
  await page.route(`**${DOC_PATH}`, (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify(doc) }),
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  const limits = JSON.stringify({ maxSlides: 2 });
  const params = new URLSearchParams({ doc: DOC_PATH, limits, mode: "slides", ...query });
  await page.goto(`${PAGE_PATH}?${params}`);
  await expect(page.locator(READY)).toHaveCount(1, { timeout: 30_000 });
}

const squeeze = (text: string) => text.replace(/\s/g, "");

test("maxSlides on screen: the deck stops at the limit and says so", async ({ page }) => {
  await open(page);
  await expect(page.locator("[data-distill-slides]")).toHaveAttribute("data-distill-slides", "2");
  await expect(page.locator(NOTICE)).toBeVisible();
  await expect(page.locator(NOTICE)).toContainText(TEXT);
});

test("maxSlides in the PDF: the slides up to the limit, then the notice page", async ({ page }) => {
  await open(page, { target: "print" });
  await expect(page.locator(SLIDE)).toHaveCount(2);
  const pdf = await parsePdf(await page.pdf({ preferCSSPageSize: true, printBackground: true }));
  expect(pdf).toHaveLength(3);
  expect(squeeze(pdf.at(-1)!.text)).toContain(squeeze(TEXT));
});
