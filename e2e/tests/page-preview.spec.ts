// `pagePreview` (m4.md 3.7): the A4 pages of a report on screen. The preview's page count is compared with the
// Chromium PDF of the same report on `target="print"`, and every print route must be the same with it on and off.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { parsePdf } from "../fixtures/pdf.ts";

const PDF_OPTIONS = { format: "A4", preferCSSPageSize: true, printBackground: true } as const;
const SAMPLES = [
  "m4-page-cover",
  "m4-page-filters",
  "m4-page-long-table",
  "m4-page-half-width",
  "m4-page-nested",
];
const PREVIEW = "[data-distill-page-preview]";
const PAPER = "[data-distill-preview-paper]";
// The messages follow the sample locale (en-US).
const NOTICE =
  "Page breaks shown here are an estimate. They vary with the browser and paper settings.";

/** What the two harness pages put on `window`. */
interface Probes {
  __distill?: { ready: boolean; resolverQueries: { purpose: string }[] };
  __printSample?: { ready: boolean };
}

test.use({ locale: "ja-JP", timezoneId: "Asia/Tokyo", viewport: { width: 1000, height: 1200 } });

const screenUrl = (sample: string, extra = "") =>
  `/e2e.html?sample=clean/${sample}&mode=report&pagePreview=1${extra}`;
const printUrl = (sample: string, path: string, preview: boolean) =>
  `/e2e-print.html?fixture=m3-sample&sample=clean/${sample}&path=${path}${preview ? "&pagePreview=1" : ""}`;

const ready = (page: Page) =>
  page.waitForFunction(() => (window as unknown as Probes).__distill?.ready === true, undefined, {
    timeout: 60_000,
  });
const printReady = (page: Page) =>
  page.waitForFunction(
    () => (window as unknown as Probes).__printSample?.ready === true,
    undefined,
    { timeout: 60_000 },
  );
const pageTexts = async (page: Page) =>
  parsePdf(await page.pdf(PDF_OPTIONS)).map((p) => p.lines.map((l) => l.text));

/** Text of the preview that is not wholly inside the margins of one sheet (screen-reader-only text aside). */
const textOutsideSheets = (page: Page) =>
  page.evaluate(() => {
    const margin = (12 * 96) / 25.4;
    const sheets = [...document.querySelectorAll("[data-distill-preview-paper]")].map((p) =>
      p.getBoundingClientRect(),
    );
    const content = document.querySelector("[data-distill-preview-content]")!;
    const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    const out: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent!.trim();
      let hidden = false;
      for (let el = node.parentElement; el && el !== content; el = el.parentElement)
        hidden ||= el.matches("style, script") || getComputedStyle(el).position === "absolute";
      if (!text || hidden) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const box = range.getBoundingClientRect();
      if (box.height === 0) continue;
      if (!sheets.some((s) => box.top >= s.top + margin - 1 && box.bottom <= s.bottom - margin + 1))
        out.push(text);
    }
    return out;
  });

for (const sample of SAMPLES) {
  test(`${sample}: the paper frames are within one page of the PDF`, async ({ page }) => {
    await page.goto(printUrl(sample, "direct", false));
    await printReady(page);
    const pdf = (await pageTexts(page)).length;
    await page.goto(screenUrl(sample));
    await ready(page);
    const frames = await page.locator(PAPER).count();
    test.info().annotations.push({ type: "pages", description: `preview ${frames}, pdf ${pdf}` });
    expect(Math.abs(frames - pdf)).toBeLessThanOrEqual(1);
    expect(await textOutsideSheets(page)).toEqual([]);
  });
}

test("the notice and a page label on every sheet", async ({ page }) => {
  await page.goto(screenUrl("m4-page-long-table"));
  await ready(page);
  await expect(page.locator("[data-distill-preview-notice]")).toHaveText(NOTICE);
  const frames = await page.locator(PAPER).count();
  const labels = page.locator("[data-distill-preview-label]");
  await expect(labels).toHaveCount(frames);
  await expect(labels.first()).toHaveText("p. 1 (estimate)");
});

test("the block after a page break starts inside the next sheet", async ({ page }) => {
  await page.goto(screenUrl("m4-page-cover"));
  await ready(page);
  const tops = await page.evaluate(() => {
    const top = (s: string) => document.querySelector(s)!.getBoundingClientRect().top;
    const first = document.querySelectorAll("[data-distill-preview-paper]")[1]!;
    const body = `[data-distill-preview-content] [data-distill-print-copy] [data-ds-card]`;
    return { second: first.getBoundingClientRect().top, block: top(body) };
  });
  // The cover takes sheet 1; the first block is at the top margin (12mm) of sheet 2 or just under it.
  expect(tops.block - tops.second).toBeGreaterThanOrEqual(45);
  expect(tops.block - tops.second).toBeLessThan(200);
});

test("a narrow screen scales the sheets to the container", async ({ page }) => {
  await page.goto(screenUrl("m4-page-half-width"));
  await ready(page);
  const frames = await page.locator(PAPER).count();
  await page.setViewportSize({ width: 390, height: 800 });
  await expect
    .poll(() =>
      page.evaluate(() => {
        const paper = document.querySelector("[data-distill-preview-paper]")!;
        const box = document.querySelector("[data-distill-page-preview]")!;
        return (
          paper.getBoundingClientRect().width - box.getBoundingClientRect().width < 0.5 &&
          document.documentElement.scrollWidth <= document.documentElement.clientWidth
        );
      }),
    )
    .toBe(true);
  await expect(page.locator(PAPER)).toHaveCount(frames);
});

test("sheets stay light on a dark screen", async ({ page }) => {
  await page.goto(screenUrl("m4-page-cover", "&colorScheme=dark"));
  await ready(page);
  const colors = await page.evaluate(() => {
    const copy = document.querySelector(
      "[data-distill-preview-content] [data-distill-print-copy]",
    )!;
    const paper = document.querySelector("[data-distill-preview-paper]")!;
    return {
      paper: getComputedStyle(paper).backgroundColor,
      text: getComputedStyle(copy).getPropertyValue("--ds-fg").trim(),
    };
  });
  expect(colors.paper).toBe("rgb(255, 255, 255)");
  expect(colors.text).toMatch(/^oklch\((0\.145|14\.5%) 0 0\)$/);
});

for (const [name, query] of [
  ["a dashboard", "mode=dashboard"],
  ["slides", "mode=slides"],
  ['target="print"', "mode=report&target=print"],
] as const) {
  test(`pagePreview is ignored on ${name}`, async ({ page }) => {
    await page.goto(`/e2e.html?sample=clean/m4-page-cover&${query}&pagePreview=1`);
    await ready(page);
    await expect(page.locator(PREVIEW)).toHaveCount(0);
  });
}

test("print media hides the preview, and Ctrl+P removes it until the dialog closes", async ({
  page,
}) => {
  await page.goto(screenUrl("m4-page-cover"));
  await ready(page);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(PREVIEW)).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(page.locator(PREVIEW)).toHaveCount(0);
  await expect(page.locator(PAPER)).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await page.emulateMedia({ media: "screen" });
  await expect(page.locator(PREVIEW)).toBeVisible();
});

for (const sample of SAMPLES) {
  test(`${sample}: Ctrl+P prints the same PDF with the preview on and off`, async ({ page }) => {
    const pdfs: string[][][] = [];
    for (const preview of [false, true]) {
      await page.goto(printUrl(sample, "ctrlp", preview));
      await printReady(page);
      pdfs.push(await pageTexts(page));
    }
    expect(pdfs[1]).toEqual(pdfs[0]);
  });

  test(`${sample}: the print button prints the same PDF with the preview on and off`, async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.print = () => {
        document.body.dataset["printed"] = "true";
      };
    });
    const pdfs: string[][][] = [];
    for (const preview of [false, true]) {
      await page.goto(printUrl(sample, "button", preview));
      await printReady(page);
      await page.locator("#print-button").click();
      await expect(page.locator("body[data-printed]")).toHaveCount(1, { timeout: 30_000 });
      // The button print itself must be in effect: without it a plain print of the page could match.
      await expect(page.locator("html[data-distill-printing]")).toHaveCount(1);
      await expect(
        page.locator("[data-distill-print-portal] [data-distill-print-copy]"),
      ).toHaveCount(1);
      pdfs.push(await pageTexts(page));
    }
    expect(pdfs[1]).toEqual(pdfs[0]);
  });
}

test("tables are fetched with purpose screen", async ({ page }) => {
  await page.goto(screenUrl("ref-table", "&rows=200"));
  await ready(page);
  const purposes = await page.evaluate(() =>
    (window as unknown as Probes).__distill!.resolverQueries.map((q) => q.purpose),
  );
  expect(purposes.length).toBeGreaterThan(0);
  expect([...new Set(purposes)]).toEqual(["screen"]);
});

test("ready only after the preview has its rows and pages", async ({ page }) => {
  await page.addInitScript(() => {
    const seen: { papers: number; copies: number }[] = [];
    (window as unknown as { __atReady: typeof seen }).__atReady = seen;
    new MutationObserver((records) => {
      for (const r of records) {
        const el = r.target as Element;
        if (el.matches("[data-distill-root]") && el.getAttribute("data-distill-ready") === "true")
          seen.push({
            papers: document.querySelectorAll("[data-distill-preview-paper]").length,
            copies: document.querySelectorAll(
              "[data-distill-preview-content] [data-distill-print-copy][data-distill-ready]",
            ).length,
          });
      }
    }).observe(document, {
      subtree: true,
      attributes: true,
      attributeFilter: ["data-distill-ready"],
    });
  });
  await page.goto(screenUrl("ref-table", "&rows=200&delay=800"));
  await ready(page);
  const atReady = await page.evaluate(
    () => (window as unknown as { __atReady: { papers: number; copies: number }[] }).__atReady,
  );
  const frames = await page.locator(PAPER).count();
  expect(frames).toBeGreaterThan(1);
  expect(atReady[0]).toEqual({ papers: frames, copies: 1 });
});

for (const [sample, extra] of [
  ["m4-page-long-table", ""],
  ["kpi-dashboard", "&colorScheme=dark"],
  ["m3-parts", "&colorScheme=dark"],
] as const) {
  test(`axe finds no violations with the preview on: ${sample}${extra}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto(screenUrl(sample, extra));
    await ready(page);
    const results = await new AxeBuilder({ page })
      .include("[data-distill-page-preview]")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(results.violations.map((v) => [v.id, v.nodes.map((n) => n.target.join(" "))])).toEqual(
      [],
    );
    expect(results.passes.length).toBeGreaterThan(0);
  });
}

test("no id inside the preview is used anywhere else", async ({ page }) => {
  await page.goto(screenUrl("m3-parts"));
  await ready(page);
  const repeated = await page.evaluate(() => {
    const preview = document.querySelector("[data-distill-page-preview]")!;
    const ids = [...document.querySelectorAll("[id]")];
    const outside = new Set(ids.filter((e) => !preview.contains(e)).map((e) => e.id));
    return ids.filter((e) => preview.contains(e) && outside.has(e.id)).map((e) => e.id);
  });
  expect(repeated).toEqual([]);
});

test("a state change holds ready again until the preview is redrawn", async ({ page }) => {
  await page.goto("/e2e.html?scenario=controlled&mode=report&pagePreview=1");
  await ready(page);
  const changes = await page.evaluate(async () => {
    const root = document.querySelector("[data-distill-root]")!;
    const seen: { ready: string | null; first: string }[] = [];
    const firstName = () =>
      document.querySelector("[data-distill-preview-content] tbody td")?.textContent ?? "";
    new MutationObserver(() =>
      seen.push({ ready: root.getAttribute("data-distill-ready"), first: firstName() }),
    ).observe(root, { attributes: true, attributeFilter: ["data-distill-ready"] });
    const w = window as unknown as { __distillParent: { setState(state: unknown): void } };
    w.__distillParent.setState({
      switch: {},
      sort: { "people-table": [{ field: "age", dir: "asc" }] },
    });
    await new Promise((r) => setTimeout(r, 2000));
    return seen;
  });
  expect(changes[0]?.ready).not.toBe("true");
  expect(changes.at(-1)).toEqual({ ready: "true", first: "Bob" });
});

test("every table row is drawn inside the margins of a sheet", async ({ page }) => {
  await page.goto(screenUrl("m4-page-long-table"));
  await ready(page);
  const rows = await page.evaluate(() => {
    const margin = (12 * 96) / 25.4;
    const sheets = [...document.querySelectorAll("[data-distill-preview-paper]")].map((p) =>
      p.getBoundingClientRect(),
    );
    const cells = document.querySelectorAll(
      "[data-distill-preview-content] tbody tr > :first-child",
    );
    let outside = 0;
    for (const cell of cells) {
      const range = document.createRange();
      range.selectNodeContents(cell);
      const text = range.getBoundingClientRect();
      const inside = sheets.some(
        (s) => text.top >= s.top + margin - 1 && text.bottom <= s.bottom - margin + 1,
      );
      if (!inside) outside++;
    }
    return { total: cells.length, outside };
  });
  expect(rows).toEqual({ total: 140, outside: 0 });
});
