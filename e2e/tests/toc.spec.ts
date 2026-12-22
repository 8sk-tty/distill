// The report's table of contents (m4.md 3.8): jumping on screen, its own page in print.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { parsePdf } from "../fixtures/pdf.ts";
import { SAMPLES_DIR } from "../fixtures/samples.ts";

const DOC_URL = "/__e2e__/toc.json";
const ROOT = "[data-distill-root]";
const READY = `${ROOT}[data-distill-ready="true"]`;
const TOC = "[data-distill-toc]";
const SAMPLE = "/e2e.html?sample=clean/m4-toc&mode=report";

test.use({ viewport: { width: 1000, height: 500 }, locale: "en-US" });

async function open(page: Page, url = SAMPLE): Promise<void> {
  await page.goto(url);
  await expect(page.locator(READY).first()).toBeVisible();
}

/** The e2e page over a document served with page.route, with the parent holding the state. */
async function openDoc(page: Page, doc: unknown, params: Record<string, string>): Promise<void> {
  await page.route(`**${DOC_URL}`, (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify(doc) }),
  );
  const search = new URLSearchParams({ scenario: "controlled", docUrl: DOC_URL, ...params });
  await open(page, `/e2e.html?${search}`);
}

const entry = (scope: Page | Locator, name: string) =>
  scope.locator(TOC).getByRole("button", { name, exact: true });

const heading = (scope: Page | Locator, name: string) =>
  scope.getByRole("heading", { name, exact: true });

const filler = (id: string) => ({
  id,
  type: "markdown",
  props: { content: Array.from({ length: 30 }, (_, i) => `Line ${i + 1}.`).join("\n\n") },
});

/** A closed section inside a closed section, far below the table of contents. */
const nestedClosed = {
  version: "1",
  meta: {
    title: "Nested",
    locale: "en-US",
    timezone: "UTC",
    generatedAt: "2026-12-01T00:00:00Z",
  },
  report: { toc: true },
  root: {
    id: "root",
    type: "grid",
    children: [
      filler("before"),
      {
        id: "outer",
        type: "section",
        title: "Outer",
        props: { collapsible: true, defaultOpen: false },
        children: [
          {
            id: "inner",
            type: "section",
            title: "Inner",
            props: { collapsible: true, defaultOpen: false },
            children: [filler("inside")],
          },
        ],
      },
      filler("after"),
    ],
  },
};

test("lists the headed sections down to tocDepth, without the empty one", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("navigation", { name: "Contents" })).toBeVisible();
  await expect(page.locator(`${TOC} li`)).toHaveText([
    "1 Overview",
    "1.1 Background",
    "1.1.1 Details",
    "Unnumbered part",
    "2 Results",
    "2.1 Closed by default",
    "3 Appendix",
  ]);
});

test("choosing an item scrolls to its heading and focuses it, without changing the URL", async ({
  page,
}) => {
  await open(page);
  const url = page.url();
  await entry(page, "3 Appendix").click();
  const target = heading(page, "3 Appendix");
  await expect(target).toBeFocused();
  await expect(target).toBeInViewport();
  expect(page.url()).toBe(url);
});

test("choosing a closed section opens it, also again after it was closed", async ({ page }) => {
  await open(page);
  const name = "2.1 Closed by default";
  await expect(page.getByRole("button", { name, expanded: false })).toHaveCount(1);
  await entry(page, name).click();
  const opened = page.getByRole("button", { name, expanded: true });
  await expect(opened).toHaveCount(1);
  await expect(heading(page, name)).toBeFocused();
  await expect(heading(page, name)).toBeInViewport();

  await opened.click();
  await entry(page, name).click();
  await expect(opened).toHaveCount(1);
  await expect(heading(page, name)).toBeFocused();
});

test("choosing a section inside closed sections opens all of them", async ({ page }) => {
  await openDoc(page, nestedClosed, { mode: "report" });
  await expect(heading(page, "1.1 Inner")).toHaveCount(0);
  await entry(page, "1.1 Inner").click();
  await expect(heading(page, "1.1 Inner")).toBeFocused();
  await expect(heading(page, "1.1 Inner")).toBeInViewport();
  for (const name of ["1 Outer", "1.1 Inner"])
    await expect(page.locator("h2, h3").getByRole("button", { name, expanded: true })).toHaveCount(
      1,
    );
  await expect(page.getByTestId("parent-state")).toContainText('"outer":true');
  await expect(page.getByTestId("parent-state")).toContainText('"inner":true');
});

test("two renderers on one page have distinct ids and jump inside their own", async ({ page }) => {
  await open(page, "/toc-two.html");
  const roots = page.locator(ROOT);
  await expect(roots).toHaveCount(2);
  await expect(page.locator(READY)).toHaveCount(2);
  const ids = await page.locator("[id]").evaluateAll((els) => els.map((e) => e.id));
  expect(new Set(ids).size).toBe(ids.length);
  await entry(roots.nth(1), "3 Appendix").click();
  await expect(heading(roots.nth(1), "3 Appendix")).toBeFocused();
});

for (const target of ["screen", "print"]) {
  test(`a dashboard has no table of contents (target=${target})`, async ({ page }) => {
    await open(page, `/e2e.html?sample=clean/m4-toc&mode=dashboard&target=${target}`);
    await expect(page.getByRole("heading", { name: /Appendix/ })).toBeVisible();
    await expect(page.locator(TOC)).toHaveCount(0);
  });
}

test("the PDF has the contents on a page of its own, after the cover and before the filter summary", async ({
  page,
}) => {
  const doc = JSON.parse(
    readFileSync(join(SAMPLES_DIR, "clean/filters-dashboard.json"), "utf8"),
  ) as { report?: unknown; root: { children: unknown[] } };
  doc.report = { cover: true, toc: true };
  doc.root.children = [
    { id: "chapter", type: "section", title: "Chapter one", children: doc.root.children },
  ];
  await openDoc(page, doc, { mode: "report", target: "print" });
  await expect(page.locator(TOC)).toHaveCount(1);
  await expect(page.locator(`${TOC} :is(a, button, [id])`)).toHaveCount(0);

  const pages = parsePdf(
    await page.pdf({ format: "A4", preferCSSPageSize: true, printBackground: true }),
  ).map((p) => p.text.replace(/\s+/g, ""));
  // Page 1 is the cover, page 2 the contents alone, page 3 starts the body with the summary.
  expect(pages.length).toBeGreaterThanOrEqual(3);
  expect(pages[0]).not.toContain("Contents");
  expect(pages[1]).toContain("Contents1Chapterone");
  expect(pages[1]).not.toContain("Filtersapplied");
  expect(pages[2]).toContain("Filtersapplied");
});

test("axe: the report with its table of contents has no WCAG 2.1 A/AA violations", async ({
  page,
}) => {
  await open(page);
  const results = await new AxeBuilder({ page })
    .include(ROOT)
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
  expect(results.passes.length).toBeGreaterThan(0);
});
