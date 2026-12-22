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

/** Opens a report that is built here (no sample), with the preview on. `extra` picks the resolver behaviour. */
async function openInline(page: Page, document: unknown, extra = "") {
  await page.route("**/preview-doc.json", (route) => route.fulfill({ json: document }));
  await page.goto(
    `${screenUrl("ref-table", extra)}&docUrl=${encodeURIComponent("/preview-doc.json")}`,
  );
}

const report = (children: unknown[], datasets: Record<string, unknown> = {}) => ({
  version: "1",
  meta: { title: "Inline preview report", locale: "en-US", timezone: "UTC" },
  datasets,
  root: { id: "root", type: "grid", children },
});

const prose = (id: string, paragraphs: number) => ({
  id,
  type: "markdown",
  props: {
    content: Array.from(
      { length: paragraphs },
      (_, i) => `${id} paragraph ${i + 1}: the quarterly figures held up against the plan.`,
    ).join("\n\n"),
  },
});

const rowsDataset = (rows: number) => ({
  type: "inline",
  columns: [{ key: "name", type: "string", label: "Name" }],
  rows: Array.from({ length: rows }, (_, i) => ({ name: `Row ${i + 1}` })),
});

const HIDE = "[data-distill-root] { display: none !important; }";

test("mounted hidden: no error from the preview, and the sheets are laid out once shown", async ({
  page,
}) => {
  const doc = report([prose("first", 40), prose("second", 40)]);
  await openInline(page, doc);
  await ready(page);
  const shown = await page.locator(PAPER).count();
  expect(shown).toBeGreaterThan(1);

  await page.addInitScript((css) => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.id = "hide";
      style.textContent = css;
      document.head.append(style);
    });
  }, HIDE);
  await page.reload();
  await ready(page);
  await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-errors", "0");
  const events = await page.evaluate(() =>
    JSON.stringify((window as unknown as { __distill: { events: unknown[] } }).__distill.events),
  );
  expect(events).not.toContain("ready_timeout");
  await page.evaluate(() => document.getElementById("hide")!.remove());
  await expect(page.locator(PAPER)).toHaveCount(shown);
  expect(await textOutsideSheets(page)).toEqual([]);
});

test("a resolver that never answers is one error, on the block, after the pages are laid out", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    const seen: number[] = [];
    (window as unknown as { __papersAtReady: number[] }).__papersAtReady = seen;
    new MutationObserver((records) => {
      for (const r of records) {
        const el = r.target as Element;
        if (el.matches("[data-distill-root]") && el.getAttribute("data-distill-ready") === "true")
          seen.push(document.querySelectorAll("[data-distill-preview-paper]").length);
      }
    }).observe(document, {
      subtree: true,
      attributes: true,
      attributeFilter: ["data-distill-ready"],
    });
  });
  const orders = { type: "ref", sourceKey: "orders", columns: rowsDataset(0).columns };
  const table = { id: "orders", type: "table", dataset: "orders" };
  await openInline(page, report([prose("first", 40), table], { orders }), "&delay=600000");
  await ready(page);
  await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-errors", "1");
  const timeouts = await page.evaluate(() =>
    (
      window as unknown as {
        __distill: { events: { diagnostics?: { code: string }[] }[] };
      }
    ).__distill.events
      .flatMap((e) => e.diagnostics ?? [])
      .filter((d) => d.code === "ready_timeout"),
  );
  expect(timeouts).toHaveLength(1);
  expect(JSON.stringify(timeouts)).not.toContain("page-preview");
  const papers = await page.evaluate(
    () => (window as unknown as { __papersAtReady: number[] }).__papersAtReady,
  );
  expect(papers[0]).toBeGreaterThan(1);
});

test("blocks after one taller than a page stay inside the margins", async ({ page }) => {
  const tall = {
    id: "tall",
    type: "markdown",
    props: { content: "one long paragraph that cannot be cut. ".repeat(900) },
  };
  await openInline(page, report([tall, prose("after", 60)]));
  await ready(page);
  expect(await page.locator(PAPER).count()).toBeGreaterThan(3);
  // The tall paragraph itself runs across the margins; everything after it must not.
  const outside = await textOutsideSheets(page);
  expect(outside.filter((t) => t.startsWith("after"))).toEqual([]);
});

test("a long table beside a short block is cut between its rows", async ({ page }) => {
  const beside = {
    id: "beside",
    type: "stack",
    props: { direction: "horizontal" },
    children: [{ id: "long", type: "table", title: "Long", dataset: "rows" }, prose("short", 2)],
  };
  await openInline(
    page,
    report([prose("lead", 3), beside, prose("after", 3)], { rows: rowsDataset(90) }),
  );
  await ready(page);
  expect(await page.locator(PAPER).count()).toBeGreaterThan(2);
  expect(await textOutsideSheets(page)).toEqual([]);
});

const half = (block: object) => ({ ...block, layout: { colSpan: 6 } });
const longTable = half({ id: "long", type: "table", title: "Long", dataset: "rows" });

test("a half-width table beside a chart is cut between its rows, as in the PDF", async ({
  page,
}) => {
  const chart = half({
    id: "chart",
    type: "chart",
    title: "Beside",
    dataset: "rows",
    props: { chartType: "bar", x: "name", series: [{ field: "size" }] },
  });
  const rows = {
    type: "inline",
    columns: [
      { key: "name", type: "string", label: "Name" },
      { key: "size", type: "number", label: "Size" },
    ],
    rows: Array.from({ length: 90 }, (_, i) => ({ name: `Row ${i + 1}`, size: i })),
  };
  await openInline(page, report([prose("lead", 3), longTable, chart], { rows }));
  await ready(page);
  const title = await page.locator(`${PREVIEW} h3`, { hasText: "Long" }).boundingBox();
  const first = await page.locator(PAPER).first().boundingBox();
  expect(title!.y).toBeLessThan(first!.y + first!.height);
  expect(await textOutsideSheets(page)).toEqual([]);
  const sheets = await page.locator(PAPER).count();
  await page.goto(page.url().replace("&pagePreview=1", "&target=print"));
  await ready(page);
  expect(Math.abs((await pageTexts(page)).length - sheets)).toBeLessThanOrEqual(1);
});

test("a source line in a horizontal stack does not glue the row to the block above", async ({
  page,
}) => {
  const beside = {
    id: "beside",
    type: "stack",
    props: { direction: "horizontal" },
    children: [
      { id: "left", type: "table", dataset: "rows", source: "Source of the left column" },
      prose("right", 12),
    ],
  };
  await openInline(
    page,
    report([prose("top", 4), prose("lead", 8), beside], { rows: rowsDataset(12) }),
  );
  await ready(page);
  const tops = await page.evaluate(() => {
    const box = (id: string) =>
      document
        .querySelector(`[data-distill-preview-content] [data-distill-block="${id}"]`)!
        .getBoundingClientRect();
    const second = document.querySelectorAll("[data-distill-preview-paper]")[1]!;
    return {
      lead: box("lead").bottom,
      row: box("left").top,
      second: second.getBoundingClientRect().top,
    };
  });
  expect(tops.lead).toBeLessThan(tops.second);
  expect(tops.row).toBeGreaterThan(tops.second);
});

test("a dark host theme keeps text readable on the sheets, with margins of the same paper", async ({
  page,
}) => {
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = ":root { --distill-bg: #111; --distill-fg: #eee; }";
      document.head.append(style);
    });
  });
  await openInline(page, report([prose("first", 40), prose("second", 40)]));
  await ready(page);
  const colors = await page.evaluate(() => {
    const get = (s: string) => getComputedStyle(document.querySelector(s)!);
    return {
      paper: get("[data-distill-preview-paper]").backgroundColor,
      mask: get("[data-distill-preview-mask]").backgroundImage,
      label: get("[data-distill-preview-label]").color,
    };
  });
  // The contrast of a paragraph against what is painted behind it: the first opaque background up from it.
  const contrast = await page.evaluate(() => {
    const canvas = document.createElement("canvas").getContext("2d")!;
    const luminance = (color: string): number | null => {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = color;
      canvas.fillRect(0, 0, 1, 1);
      const [r, g, b, alpha] = canvas.getImageData(0, 0, 1, 1).data;
      if (alpha! < 255) return null;
      const linear = (c: number) =>
        c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4;
      return 0.2126 * linear(r!) + 0.7152 * linear(g!) + 0.0722 * linear(b!);
    };
    const paragraph = document.querySelector(
      "[data-distill-preview-content] [data-distill-block] p",
    )!;
    let behind: number | null = null;
    for (let el: Element | null = paragraph; el && behind === null; el = el.parentElement)
      behind = luminance(getComputedStyle(el).backgroundColor);
    // Nothing opaque up to the content: the sheet is what is behind.
    behind ??= luminance(
      getComputedStyle(document.querySelector("[data-distill-preview-paper]")!).backgroundColor,
    );
    const text = luminance(getComputedStyle(paragraph).color)!;
    return (Math.max(text, behind!) + 0.05) / (Math.min(text, behind!) + 0.05);
  });
  expect(colors.paper).toBe("rgb(17, 17, 17)");
  expect(colors.mask).toContain("rgb(17, 17, 17)");
  expect(colors.mask).not.toContain("rgb(255, 255, 255)");
  expect(colors.label).toBe("rgb(238, 238, 238)");
  expect(contrast).toBeGreaterThan(4.5);
});

// Each case puts the short block elsewhere: within a page, across a break, on the first page, before the table.
for (const [align, rows, order] of [
  ["center", 90, "after"],
  ["end", 90, "after"],
  ["center", 40, "after"],
  ["center", 100, "after"],
  ["center", 40, "before"],
  ["end", 72, "before"],
] as const) {
  test(`a short block ${order} a ${rows}-row table, aligned to the ${align}, keeps a place as in the PDF`, async ({
    page,
  }) => {
    const long = { id: "long", type: "table", title: "Long", dataset: "rows" };
    const beside = {
      id: "beside",
      type: "stack",
      props: { direction: "horizontal", align },
      children: order === "after" ? [long, prose("short", 2)] : [prose("short", 2), long],
    };
    await openInline(
      page,
      report([prose("lead", 3), beside, prose("after", 3)], { rows: rowsDataset(rows) }),
    );
    await ready(page);
    expect(await textOutsideSheets(page)).toEqual([]);
    const sheet = await page.evaluate(() => {
      const top = document
        .querySelector('[data-distill-preview-content] [data-distill-block="short"] p')!
        .getBoundingClientRect().top;
      const sheets = [...document.querySelectorAll("[data-distill-preview-paper]")];
      // The sheets are in order, so the last one that starts above the paragraph holds it.
      return sheets.filter((s) => s.getBoundingClientRect().top < top).length - 1;
    });
    await page.goto(page.url().replace("&pagePreview=1", "&target=print"));
    await ready(page);
    const pdf = await pageTexts(page);
    const printed = pdf.findIndex((texts) => texts.join(" ").includes("short paragraph 1"));
    expect({ sheet }).toEqual({ sheet: printed });
  });
}

test("rows in a column that print zooms out move the whole way to their sheet", async ({
  page,
}) => {
  const zoomed = {
    id: "zoomed",
    type: "stack",
    children: [
      { id: "long", type: "table", title: "Long", dataset: "rows" },
      {
        id: "chart",
        type: "chart",
        dataset: "rows",
        props: { chartType: "bar", x: "name", series: [{ field: "size" }] },
      },
    ],
  };
  const beside = {
    id: "beside",
    type: "stack",
    props: { direction: "horizontal" },
    children: [zoomed, prose("middle", 1), prose("right", 1)],
  };
  const rows = {
    type: "inline",
    columns: [
      { key: "name", type: "string", label: "Name" },
      { key: "size", type: "number", label: "Size" },
    ],
    rows: Array.from({ length: 120 }, (_, i) => ({ name: `Row ${i + 1}`, size: i })),
  };
  await openInline(page, report([prose("lead", 3), beside, prose("after", 3)], { rows }));
  await ready(page);
  expect(await page.locator(PAPER).count()).toBeGreaterThan(2);
  const zoom = await page.evaluate(() => {
    let el = document.querySelector('[data-distill-preview-content] [data-distill-block="long"]');
    let product = 1;
    for (; el; el = el.parentElement) product *= Number(getComputedStyle(el).zoom) || 1;
    return product;
  });
  expect(zoom).toBeLessThan(1);
  expect(await textOutsideSheets(page)).toEqual([]);
});

test("in a shadow root the page breaks come from the stylesheets of that root", async ({
  page,
}) => {
  // Where each card starts, from the top of the first sheet.
  const tops = async (extra: string) => {
    await page.goto(screenUrl("m4-toc", extra));
    await ready(page);
    const papers = await page
      .locator(PAPER)
      .evaluateAll((all) => all.map((e) => e.getBoundingClientRect().top));
    const cards = await page
      .locator("[data-distill-preview-content] [data-ds-card]")
      .evaluateAll((all) => all.map((e) => e.getBoundingClientRect().top));
    return { sheets: papers.length, cards: cards.map((top) => Math.round(top - papers[0]!)) };
  };
  const plain = await tops("");
  expect(plain.sheets).toBeGreaterThan(1);
  expect(await tops("&shadow=styled")).toEqual(plain);
});
