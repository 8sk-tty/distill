// The report's table of contents (m4.md 3.8): jumping on screen, its own page in print.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { parsePdf } from "../fixtures/pdf.ts";
import { SAMPLES_DIR } from "../fixtures/samples.ts";

declare global {
  interface Window {
    /** `apps/playground/src/e2e/toc-host.tsx`. */
    tocHost: { allow(): void; replaceDocument(): void; onCommit?: () => void };
  }
}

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

type Host = "late" | "slow" | "veto" | "shadow" | "rebuild" | "stamp" | "bigint";

async function openHost(page: Page, host: Host): Promise<void> {
  await open(page, `/toc-host.html?host=${host}`);
}

const frames = (page: Page) =>
  page.evaluate(async () => {
    for (let i = 0; i < 5; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
  });

/**
 * Lets a late host apply its change, then moves the page's clock past the longest a pending jump
 * waits (`DEFAULT_READY_TIMEOUT_MS`, 10s).
 */
async function outlastJump(page: Page): Promise<void> {
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const now = performance.now.bind(performance);
    performance.now = () => now() + 10_000;
  });
  await frames(page);
}

test("a late host: the jump scrolls once the section is open", async ({ page }) => {
  await openHost(page, "late");
  await entry(page, "2 Last").click();
  await expect(page.getByRole("button", { name: "2 Last", expanded: true })).toHaveCount(1);
  const target = heading(page, "2 Last");
  await expect(target).toBeFocused();
  // At the top of the viewport: only possible after its content was drawn.
  await expect.poll(async () => (await target.boundingBox())?.y).toBeLessThan(50);
});

test("a late host: the jump waits for every closed section on the way", async ({ page }) => {
  await openHost(page, "late");
  await entry(page, "1.1 Plain child").click();
  await expect(heading(page, "1.1 Plain child")).toBeFocused();
  await expect(heading(page, "1.1 Plain child")).toBeInViewport();
});

for (const name of ["1.1 Plain child", "2 Last"]) {
  test(`a host that refuses: a later change does not move to "${name}"`, async ({ page }) => {
    await openHost(page, "veto");
    await entry(page, name).click();
    await outlastJump(page);
    const scrollY = await page.evaluate(() => window.scrollY);
    await expect(entry(page, name)).toBeFocused();
    expect(scrollY).toBe(0);

    await page.evaluate(() => window.tocHost.allow());
    // Opened by hand, without scrolling the page to the toggle first.
    const toggle = page.getByRole("button", { name: name === "2 Last" ? name : "1 Parent" });
    await toggle.last().evaluate((el: HTMLElement) => {
      el.focus({ preventScroll: true });
      el.click();
    });
    await expect(toggle.last()).toHaveAttribute("aria-expanded", "true");
    await outlastJump(page);
    await expect(toggle.last()).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
  });
}

test("a newer choice replaces the pending jump", async ({ page }) => {
  await openHost(page, "late");
  // Open the parent first, so the newer jump finishes before the older one could.
  await entry(page, "1.1 Plain child").click();
  await expect(heading(page, "1.1 Plain child")).toBeFocused();
  await page.evaluate(() => {
    const buttons = [...document.querySelectorAll<HTMLButtonElement>("[data-distill-toc] button")];
    for (const name of ["2 Last", "1.1 Plain child"])
      buttons.find((b) => b.textContent === name)?.click();
  });
  await expect(page.getByRole("button", { name: "2 Last", expanded: true })).toHaveCount(1);
  await outlastJump(page);
  await expect(heading(page, "1.1 Plain child")).toBeFocused();
});

for (const [host, what] of [
  ["rebuild", "a host that rebuilds the same document on every render"],
  ["stamp", "a host that stamps meta.generatedAt on every render"],
  ["bigint", "a custom block with a BigInt prop, rebuilt on every render"],
] as const) {
  test(`${what}: the jump still works`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await openHost(page, host);
    await entry(page, "2 Last").click();
    await expect(heading(page, "2 Last")).toBeFocused();
    await expect(heading(page, "2 Last")).toBeInViewport();
    expect(errors).toEqual([]);
  });
}

test("a slow host: the jump still happens when the section opens after many frames", async ({
  page,
}) => {
  await openHost(page, "slow");
  await entry(page, "2 Last").click();
  await expect(heading(page, "2 Last")).toBeFocused();
  await expect(heading(page, "2 Last")).toBeInViewport();
});

test("a document that moves the chosen section cancels the pending jump", async ({ page }) => {
  await openHost(page, "late");
  await page.evaluate(() => {
    const buttons = [...document.querySelectorAll<HTMLButtonElement>("[data-distill-toc] button")];
    buttons.find((b) => b.textContent === "2 Last")?.click();
    window.tocHost.replaceDocument();
  });
  // "Other" is section 2 now, so "Last" is section 3.
  await expect(page.getByRole("button", { name: "3 Last", expanded: true })).toHaveCount(1);
  await frames(page);
  await expect(heading(page, "3 Last")).not.toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test("a frame right after the replacing commit does not focus the section now in that place", async ({
  page,
}) => {
  await openHost(page, "veto");
  // Frames run by hand, one of them between the commit and its passive effects.
  await page.evaluate(() => {
    const queue = new Map<number, FrameRequestCallback>();
    let id = 0;
    window.requestAnimationFrame = (run) => {
      queue.set(++id, run);
      return id;
    };
    window.cancelAnimationFrame = (handle) => void queue.delete(handle);
    (window as unknown as { dueFrames: () => void }).dueFrames = () => {
      const due = [...queue.values()];
      queue.clear();
      for (const run of due) run(performance.now());
    };
  });
  await entry(page, "2 Last").click();
  await page.evaluate(() => {
    window.tocHost.onCommit = () => {
      window.tocHost.onCommit = undefined;
      (window as unknown as { dueFrames: () => void }).dueFrames();
    };
    window.tocHost.replaceDocument();
  });
  await expect(heading(page, "2 Other")).toHaveCount(1);
  await expect(heading(page, "2 Other")).not.toBeFocused();
});

test("inside a shadow root the jump still scrolls and focuses", async ({ page }) => {
  await openHost(page, "shadow");
  await entry(page, "2 Last").click();
  await expect(heading(page, "2 Last")).toBeFocused();
  await expect(heading(page, "2 Last")).toBeInViewport();
});

test("a long unbroken title wraps in a narrow container", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 600 });
  const title = "Unbroken".repeat(30);
  const doc = {
    ...nestedClosed,
    root: {
      id: "root",
      type: "grid",
      children: [{ id: "long", type: "section", title, children: [filler("text")] }],
    },
  };
  await openDoc(page, doc, { mode: "report" });
  const overflow = await page.locator(TOC).evaluate((nav) => {
    const right = nav.getBoundingClientRect().right;
    const items = [...nav.querySelectorAll("li, button")];
    return Math.max(...items.map((el) => el.getBoundingClientRect().right - right));
  });
  expect(overflow).toBeLessThanOrEqual(0.5);
});
