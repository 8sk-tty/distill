// T2.6 print e2e: the print paths, observed in real Chromium PDFs. Numbering of the sections below:
// 1 = the multi-page PDF and 3 = direct `target="print"` (the same document, one shared PDF), 2 = button print
// (`useDistillPrint`), 4 / 5 = Ctrl+P with / without Distill on the page (two cases of the same browser path).
// Always run: the print palette check (decision 2: under print a shadcn host gets the light default palette). Gated and
// skipped without the flag: the describes of `E2E_NEXT` (example-next) and `E2E_BASELINES` (print screenshots).
//
//  - `page.pdf()` fires `beforeprint` / `afterprint` on the page but never calls `window.print` (probe, see
//    .devflow/report.md). So the two Ctrl+P paths run a REAL `page.pdf()` (the events come by themselves), the
//    button path stubs `window.print`, measures the DOM under print emulation while the marker and the offscreen copy
//    are present, resets the media with `emulateMedia({ media: null })` (a leftover "screen" would make the PDF use
//    screen CSS), takes the PDF, and lets the PDF's own `afterprint` drive the cleanup that is asserted. The direct
//    `target="print"` path is a plain `page.pdf()` after readiness.
//  - There is no PDF library in the repo, so this file carries a small text extractor (node `zlib`): Skia/PDF
//    writes every text run into a subsetted font with a ToUnicode CMap. It returns, per page, the media box, the text
//    lines (with their position) and the colours that were actually painted (fill / stroke). Nothing here is committed
//    as a PDF or a baseline.
//  - The Distill content is ASCII in the fixtures (css/pdf-doc.ts) so matching is simple. The Ctrl+P path uses the
//    T2.2 fixture (Japanese text): the extracted text is NFKC-normalised (Chromium maps some kanji to Kangxi radicals).
import { inflateSync } from "node:zlib";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { nextPort } from "../playwright.config.ts";

// ---------------------------------------------------------------------------------------------------------------
// Minimal PDF text extractor
// ---------------------------------------------------------------------------------------------------------------

interface PdfObject {
  dict: string;
  stream?: Buffer;
}

interface PdfLine {
  /** Left edge of the first run, in the content box (CSS px). */
  x: number;
  /** Baseline in the content box of its page (CSS px, top = 0). */
  y: number;
  text: string;
}

interface PdfPage {
  /** MediaBox size in PDF points. */
  width: number;
  height: number;
  lines: PdfLine[];
  /** Paint operations: the colour that was current when a path was filled or stroked. */
  paints: PdfPaint[];
  /** All lines, top to bottom, joined with "\n". */
  text: string;
}

interface PdfPaint {
  kind: "fill" | "stroke";
  colour: [number, number, number];
  /** The painted path was built from rectangles (`re`): bars, boxes. Otherwise lines and curves. */
  rect: boolean;
}

/**
 * Height of one printed page's content box (273mm = 1032px) in the content stream: Skia stacks the pages of a named
 * @page one under the other, so the baseline of a run on page i is `localY + i * PAGE_STRIDE`. Measured on the real
 * PDFs (the second page's runs start at 1032 + the top margin), not derived from the CSS.
 */
const PAGE_STRIDE = 1032;

function parseObjects(buf: Buffer): Map<number, PdfObject> {
  const text = buf.toString("latin1");
  const objects = new Map<number, PdfObject>();
  const header = /(\d+) 0 obj/g;
  let match: RegExpExecArray | null;
  while ((match = header.exec(text)) !== null) {
    const id = Number(match[1]);
    const start = match.index + match[0].length;
    const streamAt = text.indexOf("stream", start);
    const endAt = text.indexOf("endobj", start);
    if (streamAt !== -1 && streamAt < endAt) {
      const dict = text.slice(start, streamAt);
      const length = Number(/\/Length (\d+)/.exec(dict)?.[1]);
      let from = streamAt + "stream".length;
      if (text[from] === "\r") from++;
      if (text[from] === "\n") from++;
      let data = buf.subarray(from, from + length);
      if (dict.includes("/FlateDecode")) data = inflateSync(data);
      objects.set(id, { dict, stream: data });
      header.lastIndex = from + length;
    } else {
      objects.set(id, { dict: text.slice(start, endAt) });
      header.lastIndex = endAt;
    }
  }
  return objects;
}

const refOf = (dict: string, key: string): number | undefined => {
  const found = new RegExp(`/${key} (\\d+) 0 R`).exec(dict)?.[1];
  return found === undefined ? undefined : Number(found);
};

interface CMap {
  codeBytes: number;
  map: Map<number, string>;
}

function parseCMap(text: string): CMap {
  const map = new Map<number, string>();
  const chars = (hex: string) =>
    (hex.match(/.{4}/g) ?? []).map((unit) => String.fromCharCode(parseInt(unit, 16))).join("");
  for (const block of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))
    for (const entry of (block[1] ?? "").matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g))
      map.set(parseInt(entry[1] ?? "", 16), chars((entry[2] ?? "").padStart(4, "0")));
  for (const block of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g))
    for (const entry of (block[1] ?? "").matchAll(
      /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<[0-9a-fA-F]+>|\[[^\]]*\])/g,
    )) {
      const low = parseInt(entry[1] ?? "", 16);
      const high = parseInt(entry[2] ?? "", 16);
      const target = entry[3] ?? "";
      if (target.startsWith("["))
        [...target.matchAll(/<([0-9a-fA-F]+)>/g)].forEach((unit, i) =>
          map.set(low + i, chars((unit[1] ?? "").padStart(4, "0"))),
        );
      else
        for (let code = low; code <= high; code++)
          map.set(code, String.fromCharCode(parseInt(target.slice(1, -1), 16) + code - low));
    }
  const codeBytes = (/begincodespacerange\s*<([0-9a-fA-F]+)>/.exec(text)?.[1]?.length ?? 4) / 2;
  return { codeBytes, map };
}

type Rgb = [number, number, number];

/** Pages in document order: a walk from the Catalog's /Pages through /Kids (Skia nests the tree, 8 kids per node).
 *  The leaf count is checked against every `/Type /Page` object in the file, so a page can never be dropped silently
 *  (which would let a negative `not.toContain(...)` check pass for the wrong reason). */
function pageObjectIds(objects: Map<number, PdfObject>, text: string): number[] {
  const catalog = Number(/\/Root (\d+) 0 R/.exec(text)?.[1]);
  const treeRoot = refOf(objects.get(catalog)?.dict ?? "", "Pages");
  if (treeRoot === undefined) throw new Error("PDF has no Catalog /Pages");
  const leaves: number[] = [];
  const walk = (id: number) => {
    const node = objects.get(id);
    if (!node) throw new Error(`missing page tree node ${id}`);
    if (/\/Type \/Pages\b/.test(node.dict))
      for (const kid of (/\/Kids \[([^\]]*)\]/.exec(node.dict)?.[1] ?? "").matchAll(/(\d+) 0 R/g))
        walk(Number(kid[1]));
    else leaves.push(id);
  };
  walk(treeRoot);
  const inFile = [...objects.values()].filter((o) => /\/Type \/Page\b(?!s)/.test(o.dict)).length;
  if (leaves.length !== inFile)
    throw new Error(
      `PDF page tree walk found ${leaves.length} pages but the file holds ${inFile} /Type /Page objects`,
    );
  return leaves;
}

/** Paint operations of a content stream: the fill / stroke colour current at each painting operator. */
function parsePaints(stream: string): PdfPaint[] {
  const paints: PdfPaint[] = [];
  let fill: Rgb = [0, 0, 0];
  let stroke: Rgb = [0, 0, 0];
  const saved: { fill: Rgb; stroke: Rgb }[] = [];
  let args: string[] = [];
  let rect = false;
  for (const token of stream.split(/\s+/)) {
    if (!/^[A-Za-z][A-Za-z0-9*]*$/.test(token)) {
      args.push(token);
      continue;
    }
    const rgb = args.slice(-3).map(Number) as Rgb;
    if (token === "rg") fill = rgb;
    else if (token === "RG") stroke = rgb;
    else if (token === "q") saved.push({ fill, stroke });
    else if (token === "Q") ({ fill, stroke } = saved.pop() ?? { fill, stroke });
    else if (token === "re") rect = true;
    if (["f", "F", "f*", "B", "B*", "b", "b*"].includes(token))
      paints.push({ kind: "fill", colour: fill, rect });
    if (["S", "s", "B", "B*", "b", "b*"].includes(token))
      paints.push({ kind: "stroke", colour: stroke, rect });
    if (["f", "F", "f*", "S", "s", "B", "B*", "b", "b*", "n"].includes(token)) rect = false;
    args = [];
  }
  return paints;
}

function parsePdf(buf: Buffer): PdfPage[] {
  const objects = parseObjects(buf);
  const kids = pageObjectIds(objects, buf.toString("latin1"));
  const cmaps = new Map<number, CMap | null>();
  return kids.map((kid, pageIndex) => {
    const page = objects.get(kid)!;
    const box = (/\/MediaBox \[([^\]]*)\]/.exec(page.dict)?.[1] ?? "")
      .trim()
      .split(/\s+/)
      .map(Number);
    const resources = refOf(page.dict, "Resources");
    const resourceDict = resources === undefined ? page.dict : (objects.get(resources)?.dict ?? "");
    const fontRef = refOf(resourceDict, "Font");
    const fontText =
      fontRef === undefined
        ? (/\/Font <<([^>]*)>>/.exec(resourceDict)?.[1] ?? "")
        : (objects.get(fontRef)?.dict ?? "");
    const fonts = new Map(
      [...fontText.matchAll(/\/(\w+) (\d+) 0 R/g)].map((m) => [m[1] ?? "", Number(m[2])] as const),
    );
    const contents = refOf(page.dict, "Contents");
    const stream =
      (contents === undefined ? undefined : objects.get(contents)?.stream)?.toString("latin1") ??
      "";

    const runs: { x: number; y: number; text: string }[] = [];
    let font: string | undefined;
    let at = { x: 0, y: 0 };
    for (const op of stream.matchAll(
      /\/(\w+) [\d.]+ Tf|<([0-9a-fA-F]*)> Tj|\[([^\]]*)\] TJ|1 0 0 -1 ([-\d.]+) ([-\d.]+) Tm/g,
    )) {
      if (op[1]) font = op[1];
      else if (op[4] !== undefined) at = { x: Number(op[4]), y: Number(op[5]) };
      else {
        const fontId = font === undefined ? undefined : fonts.get(font);
        if (fontId === undefined) continue;
        if (!cmaps.has(fontId)) {
          const toUnicode = refOf(objects.get(fontId)?.dict ?? "", "ToUnicode");
          const cmap =
            toUnicode === undefined
              ? undefined
              : objects.get(toUnicode)?.stream?.toString("latin1");
          cmaps.set(fontId, cmap === undefined ? null : parseCMap(cmap));
        }
        const cmap = cmaps.get(fontId);
        if (!cmap) continue;
        const hexes =
          op[2] !== undefined
            ? [op[2]]
            : [...(op[3] ?? "").matchAll(/<([0-9a-fA-F]*)>/g)].map((m) => m[1] ?? "");
        let text = "";
        for (const hex of hexes)
          for (const code of hex.match(new RegExp(`.{${cmap.codeBytes * 2}}`, "g")) ?? [])
            text += cmap.map.get(parseInt(code, 16)) ?? "?";
        runs.push({ ...at, text });
      }
    }

    const byLine = new Map<number, { x: number; text: string }[]>();
    for (const run of runs) byLine.set(run.y, [...(byLine.get(run.y) ?? []), run]);
    const lines = [...byLine]
      .sort((a, b) => a[0] - b[0])
      .map(([y, parts]) => {
        const sorted = [...parts].sort((a, b) => a.x - b.x);
        return {
          x: sorted[0]?.x ?? 0,
          y: y - pageIndex * PAGE_STRIDE,
          text: sorted
            .map((p) => p.text)
            .join("")
            .normalize("NFKC"),
        };
      });
    return {
      width: box[2] ?? 0,
      height: box[3] ?? 0,
      lines,
      paints: parsePaints(stream),
      text: lines.map((l) => l.text).join("\n"),
    };
  });
}

/** The page numbers (0-based) on which `needle` occurs, once per occurrence. */
const occurrences = (pages: PdfPage[], needle: string): number[] =>
  pages.flatMap((p, i) => p.lines.filter((l) => l.text.includes(needle)).map(() => i));

// ---------------------------------------------------------------------------------------------------------------
// Shared page helpers
// ---------------------------------------------------------------------------------------------------------------

const MM = 96 / 25.4;
/** A4 content width: 210mm - 2 x 12mm margins, in CSS px. */
const CONTENT_PX = 186 * MM;
const PRINTING = "html[data-distill-printing]";
const READY = '[data-distill-root][data-distill-ready="true"]';
const RESOLVER_MS = 2000;
const ORDER_PRINT_ROWS = 40;
const ORDER_OMITTED = 30;

declare global {
  interface Window {
    __pdfFixture?: {
      resolverStart?: number;
      resolverDone?: number;
      readyAt?: number;
      errors?: number;
    };
    __t26: {
      calls: { marker: boolean; copyReady: string | null; copies: number; portals: number }[];
      events: {
        type: string;
        marker: boolean;
        targets: string[];
        copies: number;
        portals: number;
      }[];
      markerEverSet: boolean;
    };
  }
}

/** Installed before the page's own scripts: a `window.print` stub that records what the page looked like, a log of
 *  `beforeprint` / `afterprint` (the listener is added after React's, so it sees the committed result), and a
 *  MutationObserver that notices if the marker is ever set. */
async function instrument(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const state: Window["__t26"] = { calls: [], events: [], markerEverSet: false };
    window.__t26 = state;
    const snapshot = () => ({
      marker: document.documentElement.hasAttribute("data-distill-printing"),
      targets: [...document.querySelectorAll(".ds-root")].map(
        (el) => el.getAttribute("data-distill-target") ?? "",
      ),
      copies: document.querySelectorAll("[data-distill-print-copy]").length,
      portals: document.querySelectorAll("[data-distill-print-portal]").length,
    });
    window.print = () => {
      const copy = document.querySelector("[data-distill-print-copy]");
      state.calls.push({
        marker: document.documentElement.hasAttribute("data-distill-printing"),
        copyReady: copy?.getAttribute("data-distill-ready") ?? null,
        copies: snapshot().copies,
        portals: snapshot().portals,
      });
    };
    new MutationObserver(() => {
      if (document.documentElement.hasAttribute("data-distill-printing"))
        state.markerEverSet = true;
    }).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-distill-printing"],
    });
    // Listeners added after the page mounted (by `watchPrintEvents`) run after React's own.
  });
}

/** Adds the logging `beforeprint` / `afterprint` listeners once the page (and so React's own listeners) is up. */
function watchPrintEvents(page: Page): Promise<void> {
  return page.evaluate(() => {
    const log = (type: string) => () =>
      window.__t26.events.push({
        type,
        marker: document.documentElement.hasAttribute("data-distill-printing"),
        targets: [...document.querySelectorAll(".ds-root")].map(
          (el) => el.getAttribute("data-distill-target") ?? "",
        ),
        copies: document.querySelectorAll("[data-distill-print-copy]").length,
        portals: document.querySelectorAll("[data-distill-print-portal]").length,
      });
    window.addEventListener("beforeprint", log("beforeprint"));
    window.addEventListener("afterprint", log("afterprint"));
  });
}

async function newPage(
  browser: Browser,
  baseURL: string | undefined,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    baseURL,
    locale: "ja-JP",
    timezoneId: "Asia/Tokyo",
    viewport: { width: 1000, height: 1200 },
  });
  await instrument(context);
  return { context, page: await context.newPage() };
}

/** The same options as `PDF_OPTIONS` in apps/example-next/scripts/print-pdf.mjs (the automated PDF of the library). */
const PDF_OPTIONS = { format: "A4", preferCSSPageSize: true, printBackground: true } as const;
const pdfOf = async (page: Page) => parsePdf(await page.pdf(PDF_OPTIONS));

const frames = (page: Page) =>
  page.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
  );

/** What a print would show of the host: every element of the body that is displayed in print media but neither a
 *  Distill root, nor inside one, nor an ancestor of one (or of the print portal). */
const visibleHostElements = (page: Page) =>
  page.evaluate(() =>
    [...document.body.querySelectorAll("*")]
      .filter(
        (el) =>
          getComputedStyle(el).display !== "none" &&
          !el.closest(".ds-root") &&
          !el.querySelector(".ds-root, [data-distill-print-portal]") &&
          !el.closest("[data-distill-print-portal]"),
      )
      .map(
        (el) =>
          `${el.tagName.toLowerCase()}${el.hasAttribute("data-host-ui") ? "[data-host-ui]" : ""}: ${(el.textContent ?? "").slice(0, 30)}`,
      ),
  );

/** Geometry of the print tree under print emulation (decision 1: charts inside the A4 content box). */
async function printGeometry(page: Page, rootSelector: string) {
  return page.evaluate((selector) => {
    const root = document.querySelector(selector) as HTMLElement;
    const r = root.getBoundingClientRect();
    return {
      root: { left: r.left, right: r.right, width: r.width },
      charts: [...root.querySelectorAll("svg.recharts-surface")].map((svg) => {
        const b = svg.getBoundingClientRect();
        return {
          left: b.left,
          right: b.right,
          painted: svg.querySelectorAll(
            ".recharts-bar-rectangle, .recharts-line-curve, .recharts-rectangle, path[fill]:not([fill='none']), path[stroke]",
          ).length,
        };
      }),
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    };
  }, rootSelector);
}

const ORDER_ROW = /^ORD-(\d{4})Customer (\d{2})(Starter|Team|Enterprise)([\d,]+)$/;
const orderRows = (pages: PdfPage[]) =>
  pages.flatMap((p, pageIndex) =>
    p.lines.flatMap((line) =>
      ORDER_ROW.test(line.text) ? [{ pageIndex, ...line, match: ORDER_ROW.exec(line.text)! }] : [],
    ),
  );
const HEADER = "Order IDCustomerPlanAmount";

function expectA4(pages: PdfPage[]) {
  expect(pages.length, "several pages").toBeGreaterThanOrEqual(3);
  for (const [i, p] of pages.entries()) {
    expect(Math.abs(p.width - 595.28), `page ${i} width ${p.width}pt`).toBeLessThan(1);
    expect(Math.abs(p.height - 841.89), `page ${i} height ${p.height}pt`).toBeLessThan(1.5);
  }
}

/** The whole-report assertions shared by the direct and the button PDF. `sorted` = the rows are in ascending amount. */
function expectReportPdf(pages: PdfPage[], { sorted }: { sorted: boolean }) {
  expectA4(pages);

  // Whole rows: every printed row is one line with all four cells, appears once, and ends inside the content box.
  const rows = orderRows(pages);
  expect(rows, "40 order rows printed (print.maxRows)").toHaveLength(ORDER_PRINT_ROWS);
  expect(
    new Set(rows.map((r) => r.match[1])).size,
    "each row exactly once (none split across pages)",
  ).toBe(ORDER_PRINT_ROWS);
  for (const row of rows) {
    expect(row.y, `${row.text} starts inside page ${row.pageIndex}`).toBeGreaterThan(0);
    expect(
      row.y,
      `${row.text} baseline within the ${PAGE_STRIDE}px content height of page ${row.pageIndex}`,
    ).toBeLessThanOrEqual(PAGE_STRIDE);
  }
  if (sorted) {
    const amounts = rows.map((r) => Number((r.match[4] ?? "").replaceAll(",", "")));
    expect(amounts, "ascending by amount").toEqual([...amounts].sort((a, b) => a - b));
    // The sort applies to the whole data set before the cut: the printed rows are the 40 smallest amounts of all 70.
    const smallest = Array.from({ length: 70 }, (_, i) => 12_000 + ((i * 7919) % 90_000))
      .sort((a, b) => a - b)
      .slice(0, ORDER_PRINT_ROWS);
    expect(amounts, "the 40 smallest amounts, not the first 40 rows sorted").toEqual(smallest);
  } else {
    expect(
      rows.map((r) => r.match[1]),
      "table order",
    ).toEqual(Array.from({ length: ORDER_PRINT_ROWS }, (_, i) => String(i + 1).padStart(4, "0")));
    expect(pages.map((p) => p.text).join("\n")).not.toContain("ORD-0041");
  }

  // Repeated header: the table spans several pages and every one of them starts with the header line.
  const rowPages = [...new Set(rows.map((r) => r.pageIndex))];
  expect(rowPages.length, "the table spans several pages").toBeGreaterThanOrEqual(2);
  for (const pageIndex of rowPages) {
    const page = pages[pageIndex]!;
    const header = page.lines.filter((l) => l.text.startsWith(HEADER)); // the sorted column adds a "↑"
    expect(header, `page ${pageIndex} carries the table header`).toHaveLength(1);
    const first = page.lines.find((l) => ORDER_ROW.test(l.text))!;
    expect(header[0]!.y, `page ${pageIndex}: header above the first row`).toBeLessThan(first.y);
  }
  expect(occurrences(pages, HEADER), "one header per page, none extra").toEqual(rowPages);

  // Truncation line: once, after the last printed row.
  const omitted = occurrences(pages, `${ORDER_OMITTED} more rows`);
  expect(omitted, "the truncation line appears once").toHaveLength(1);
  expect(omitted[0]!, "after the rows").toBeGreaterThanOrEqual(Math.max(...rowPages));
}

const isBlue = ([r, g, b]: [number, number, number]) => b > 0.5 && b - r > 0.3 && b - g > 0.1;
/** Bars are filled rectangles; a line series is a stroked path that is not made of rectangles (legend dots are curve fills). */
const hasBarFill = (page: PdfPage) =>
  page.paints.some((p) => p.kind === "fill" && p.rect && isBlue(p.colour));
const hasLineStroke = (page: PdfPage) =>
  page.paints.some((p) => p.kind === "stroke" && !p.rect && isBlue(p.colour));

/** Each chart kind is evidenced on the page that holds its title: bars by a blue filled rectangle, the line series by
 *  a blue stroked path. Axis labels (dates) are printed on the same pages. */
function expectChartMarks(pages: PdfPage[], barTitles: string[], lineTitle: string) {
  const barPages = [...new Set(barTitles.flatMap((title) => occurrences(pages, title)))];
  const linePages = [...new Set(occurrences(pages, lineTitle))];
  expect(barPages.length, "bar chart titles are printed").toBeGreaterThanOrEqual(1);
  expect(linePages.length, "line chart title is printed").toBeGreaterThanOrEqual(1);
  for (const i of barPages)
    expect(hasBarFill(pages[i]!), `bar fill colour on page ${i}`).toBe(true);
  for (const i of linePages)
    expect(hasLineStroke(pages[i]!), `line series colour stroked on page ${i}`).toBe(true);
}

// ---------------------------------------------------------------------------------------------------------------
// Path 1 + 3: the report as `target="print"` (automated PDF) in host chrome
// ---------------------------------------------------------------------------------------------------------------

test.describe("PDF of the multi-page report (direct target=print)", () => {
  test.describe.configure({ mode: "serial" });
  let context: BrowserContext;
  let page: Page;
  let pages: PdfPage[];
  let early: { ready: string | null; sinceResolverStart: number };
  let timeline: NonNullable<Window["__pdfFixture"]>;

  test.beforeAll(async ({ browser, baseURL }) => {
    ({ context, page } = await newPage(browser, baseURL));
    await page.goto("/e2e-print.html?fixture=pdf-direct");
    await page.waitForFunction(() => window.__pdfFixture?.resolverStart !== undefined);
    // One synchronous sample while the 2 s resolver is still pending.
    early = await page.evaluate(() => ({
      ready:
        document.querySelector("[data-distill-root]")?.getAttribute("data-distill-ready") ?? null,
      sinceResolverStart: performance.now() - (window.__pdfFixture?.resolverStart ?? Number.NaN),
    }));
    await page.waitForSelector(READY, { state: "attached", timeout: 30_000 });
    timeline = (await page.evaluate(() => window.__pdfFixture))!;
    // The PDF is taken right at readiness, with no extra wait: it must already hold the resolved rows.
    pages = await pdfOf(page);
  });
  test.afterAll(async () => {
    await context?.close();
  });

  test("ready only after the 2 s resolver; the PDF taken at readiness holds the resolved rows", async () => {
    expect(
      early.sinceResolverStart,
      "the sample was taken while the resolver was pending",
    ).toBeLessThan(RESOLVER_MS);
    expect(early.ready, "not ready while the resolver is pending").not.toBe("true");
    expect(
      timeline.resolverDone! - timeline.resolverStart!,
      "the resolver took its 2 s",
    ).toBeGreaterThanOrEqual(RESOLVER_MS - 50);
    expect(timeline.readyAt!, "ready after the resolver answered").toBeGreaterThanOrEqual(
      timeline.resolverDone!,
    );
    expect(timeline.errors).toBe(0);
    const text = pages.map((p) => p.text).join("\n");
    for (let i = 1; i <= 5; i++) expect(text, `resolved row REMOTE-${i}`).toContain(`REMOTE-${i}`);
  });

  test("A4 pages; whole rows; repeated header; truncation line", async () => {
    expectReportPdf(pages, { sorted: false });
  });

  test("charts are drawn: three charts with marks in the DOM, axis labels and the series colour in the PDF", async () => {
    expectChartMarks(pages, ["Monthly sales (full)", "Sales (half)"], "MRR (half)");
    for (const title of ["Monthly sales (full)", "Sales (half)", "MRR (half)"])
      for (const i of occurrences(pages, title))
        expect(pages[i]!.text, `chart axis labels on page ${i}`).toMatch(/Jan 1, 2026/);
    await page.emulateMedia({ media: "print" });
    await frames(page);
    const g = await printGeometry(page, ".ds-root");
    expect(g.charts, "full + two half-width charts").toHaveLength(3);
    for (const [i, c] of g.charts.entries())
      expect(c.painted, `chart ${i} has painted marks`).toBeGreaterThan(0);
  });

  test("the host UI is not in the PDF; the report is the only thing printed (DOM under print media)", async () => {
    const text = pages.map((p) => p.text).join("\n");
    expect(text).not.toContain("HOST-CHROME");
    expect(text).toContain("Summary");
    expect(text).toContain("NOTES-LAST-BLOCK");
    expect(await page.locator(PRINTING).count(), "target=print sets the marker").toBe(1);
    expect(await page.locator("[data-distill-print-copy]").count(), "no extra copy").toBe(0);
    await page.emulateMedia({ media: "print" });
    await frames(page);
    expect(await visibleHostElements(page), "nothing but the report is displayed").toEqual([]);
    expect(
      await page
        .locator("[data-host-ui]")
        .evaluateAll((els) => els.map((el) => getComputedStyle(el).display)),
    ).toEqual(["none", "none", "none"]);
  });

  test("charts stay inside the A4 content box (decision 1: asserted on direct print)", async () => {
    await page.emulateMedia({ media: "print" });
    await frames(page);
    const g = await printGeometry(page, ".ds-root");
    expect(Math.abs(g.root.width - CONTENT_PX), `root ${g.root.width}px vs 186mm`).toBeLessThan(1);
    expect(g.root.left, "no host padding offsets the report").toBeLessThan(1);
    for (const [i, c] of g.charts.entries()) {
      expect(c.left, `chart ${i} left`).toBeGreaterThanOrEqual(g.root.left - 0.5);
      expect(c.right, `chart ${i} right`).toBeLessThanOrEqual(g.root.right + 0.5);
    }
    expect(g.scrollWidth).toBeLessThanOrEqual(g.clientWidth + 0.5);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Path 2: button print (useDistillPrint)
// ---------------------------------------------------------------------------------------------------------------

test.describe("button print (useDistillPrint)", () => {
  test.describe.configure({ mode: "serial" });
  let context: BrowserContext;
  let page: Page;
  let pages: PdfPage[];
  let during: Awaited<ReturnType<typeof snapshotDom>>;
  let hostVisible: string[];
  let geometry: Awaited<ReturnType<typeof printGeometry>>;
  let events: Window["__t26"]["events"];

  const snapshotDom = (p: Page) =>
    p.evaluate(() => ({
      marker: document.documentElement.hasAttribute("data-distill-printing"),
      copies: document.querySelectorAll("[data-distill-print-copy]").length,
      portals: [...document.querySelectorAll("[data-distill-print-portal]")].map((el) => ({
        parent: el.parentElement?.tagName,
        inert: el.hasAttribute("inert"),
        ariaHidden: el.getAttribute("aria-hidden"),
      })),
      targets: [...document.querySelectorAll(".ds-root")].map((el) =>
        el.getAttribute("data-distill-target"),
      ),
    }));

  test.beforeAll(async ({ browser, baseURL }) => {
    ({ context, page } = await newPage(browser, baseURL));
    await page.goto("/e2e-print.html?fixture=pdf-button");
    await expect(page.locator(READY)).toHaveCount(1, { timeout: 30_000 });
    await watchPrintEvents(page);
    // Operate the screen: switch to "Beta view", sort the orders table by Amount ascending.
    await page.getByRole("combobox", { name: "View" }).selectOption({ index: 1 });
    const table = page.locator('[data-distill-root] [data-distill-block="orders-table"]');
    await table.getByRole("button", { name: "Amount" }).click();
    await expect(table.locator("thead th").nth(3)).toHaveAttribute("aria-sort", "ascending");
    await page.locator("#print-button").click();
    await expect
      .poll(() => page.evaluate(() => window.__t26.calls.length), { timeout: 30_000 })
      .toBe(1);
    // The print dialog is "open": marker and copy stay. This is what the browser prints. Measure it before the PDF,
    // because page.pdf() fires the real `afterprint` at its end, which is the cleanup under test.
    during = await snapshotDom(page);
    await page.emulateMedia({ media: "print" });
    await frames(page);
    hostVisible = await visibleHostElements(page);
    geometry = await printGeometry(page, "[data-distill-print-copy]");
    await page.emulateMedia({ media: null });
    pages = await pdfOf(page);
    events = await page.evaluate(() => window.__t26.events);
  });
  test.afterAll(async () => {
    await context?.close();
  });

  test("window.print() ran inside the marker on a ready, offscreen, inert copy", async () => {
    const [call] = await page.evaluate(() => window.__t26.calls);
    expect(call).toMatchObject({ marker: true, copyReady: "true", copies: 1, portals: 1 });
    expect(during.marker).toBe(true);
    expect(during.copies).toBe(1);
    expect(during.portals).toEqual([{ parent: "BODY", inert: true, ariaHidden: "true" }]);
    expect([...during.targets].sort(), "the screen tree plus the print copy").toEqual([
      "print",
      "screen",
    ]);
  });

  test("the PDF carries the switch and sort state; A4, whole rows, repeated header, truncation line", async () => {
    const text = pages.map((p) => p.text).join("\n");
    expect(text, "switch: the chosen candidate").toContain("BETA-BODY");
    expect(text, "switch: not the other one").not.toContain("ALPHA-BODY");
    expectReportPdf(pages, { sorted: true });
    for (let i = 1; i <= 5; i++)
      expect(text, `remote row REMOTE-${i} (print fetch resolved)`).toContain(`REMOTE-${i}`);
  });

  test("the host UI is not in the PDF; only the copy is displayed; charts drawn and inside the content box", async () => {
    const text = pages.map((p) => p.text).join("\n");
    expect(text).not.toContain("HOST-CHROME");
    expect(
      text.split("NOTES-LAST-BLOCK").length - 1,
      "the screen tree is hidden too: the report is printed once",
    ).toBe(1);
    expectChartMarks(pages, ["Monthly sales (full)", "Sales (half)"], "MRR (half)");
    expect(hostVisible, "nothing but the copy is displayed under print media").toEqual([]);
    const g = geometry;
    expect(g.charts, "full + two half-width charts in the copy").toHaveLength(3);
    expect(
      Math.abs(g.root.width - CONTENT_PX),
      `copy root ${g.root.width}px vs 186mm`,
    ).toBeLessThan(1);
    for (const [i, c] of g.charts.entries()) {
      expect(c.painted, `chart ${i} painted`).toBeGreaterThan(0);
      expect(c.left, `chart ${i} left`).toBeGreaterThanOrEqual(g.root.left - 0.5);
      expect(c.right, `chart ${i} right`).toBeLessThanOrEqual(g.root.right + 0.5);
    }
  });

  test("page.pdf() beforeprint is ignored under the marker; its afterprint cleans up marker, copy and portal", async () => {
    expect(events.map((e) => e.type)).toEqual(["beforeprint", "afterprint"]);
    expect(
      events[0],
      "beforeprint with the marker set: nothing is swapped, the copy is the print tree",
    ).toMatchObject({ marker: true, copies: 1, portals: 1 });
    expect([...events[0]!.targets].sort()).toEqual(["print", "screen"]);
    await expect(page.locator("[data-distill-print-copy]")).toHaveCount(0);
    await expect(page.locator("[data-distill-print-portal]")).toHaveCount(0);
    await expect(page.locator(PRINTING)).toHaveCount(0);
    await expect(page.getByTestId("print-status")).toHaveText("idle");
    // The screen state is untouched.
    await expect(page.locator(READY)).toHaveCount(1);
    await expect(page.getByRole("combobox", { name: "View" })).toHaveValue(/beta/);
    await expect(
      page.locator('[data-distill-root] [data-distill-block="orders-table"] thead th').nth(3),
    ).toHaveAttribute("aria-sort", "ascending");
    expect(await page.evaluate(() => window.__t26.calls.length), "exactly one window.print()").toBe(
      1,
    );
    expect((await snapshotDom(page)).targets, "only the screen tree is left").toEqual(["screen"]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Path 4 + 5: Ctrl+P (page.pdf() fires beforeprint / afterprint by itself)
// ---------------------------------------------------------------------------------------------------------------

test.describe("Ctrl+P with Distill on the page", () => {
  test("the host stays in the PDF; the Distill part is redrawn from the snapshot; no marker, copy or portal", async ({
    browser,
    baseURL,
  }) => {
    const { context, page } = await newPage(browser, baseURL);
    try {
      await page.goto("/e2e-print.html?fixture=css-host-ctrlp");
      await page.waitForFunction(
        () =>
          (window as unknown as { __cssFixture?: { ready: boolean } }).__cssFixture?.ready === true,
      );
      await watchPrintEvents(page);
      const pages = await pdfOf(page);

      const events = await page.evaluate(() => window.__t26.events);
      expect(
        events.map((e) => e.type),
        "page.pdf() fires both events, in order",
      ).toEqual(["beforeprint", "afterprint"]);
      expect(events[0], "beforeprint: print tree committed, no marker, no copy").toMatchObject({
        marker: false,
        targets: ["print"],
        copies: 0,
        portals: 0,
      });
      expect(events[1], "afterprint: back to the screen tree").toMatchObject({
        marker: false,
        targets: ["screen"],
        copies: 0,
        portals: 0,
      });
      expect(
        await page.evaluate(() => window.__t26.markerEverSet),
        "the marker is never set on this path",
      ).toBe(false);

      // Host UI stays, in page order: toolbar, nav, then the report, then the footer.
      const all = pages.map((p) => p.text).join("\n");
      const at = (needle: string) => all.indexOf(needle);
      expect(at("host toolbar (Ctrl+P keeps me)")).toBeGreaterThanOrEqual(0);
      expect(at("host nav")).toBeGreaterThan(at("host toolbar"));
      expect(at("ORD-0001")).toBeGreaterThan(at("host nav"));
      expect(at("host footer (Ctrl+P keeps me)")).toBeGreaterThan(at("ORD-0070"));
      for (const needle of ["host toolbar", "host nav", "host footer"])
        expect(occurrences(pages, needle), `${needle} once`).toHaveLength(1);

      // Redrawn from the snapshot: the print tree has every row.
      const ids = pages.flatMap((p) =>
        p.lines.flatMap((l) => /^ORD-(\d{4})/.exec(l.text)?.[0] ?? []),
      );
      expect(ids, "all 70 rows, once, in order").toEqual(
        Array.from({ length: 70 }, (_, i) => `ORD-${String(i + 1).padStart(4, "0")}`),
      );
      const rowPages = [
        ...new Set(
          pages.flatMap((p, i) => (p.lines.some((l) => /^ORD-\d{4}/.test(l.text)) ? [i] : [])),
        ),
      ];
      expect(rowPages.length, "the table spans several pages").toBeGreaterThanOrEqual(2);
      for (const i of rowPages)
        expect(
          pages[i]!.lines.filter((l) => l.text.startsWith("受注ID")),
          `page ${i} repeats the table header`,
        ).toHaveLength(1);
      expect(
        all.split("MRR（全幅）".normalize("NFKC")).length - 1,
        "the report is printed once",
      ).toBe(1);
      for (const [i, p] of pages.entries()) {
        expect(Math.abs(p.width - 595.28), `page ${i} width`).toBeLessThan(1);
        expect(Math.abs(p.height - 841.89), `page ${i} height`).toBeLessThan(1.5);
      }
    } finally {
      await context.close();
    }
  });
});

test.describe("Ctrl+P without Distill on the page", () => {
  test("the page prints normally: everything the host shows is in the PDF, nothing was touched", async ({
    browser,
    baseURL,
  }) => {
    const { context, page } = await newPage(browser, baseURL);
    try {
      await page.goto("/e2e-print.html?fixture=css-host-plain");
      await page.waitForSelector('[data-host="footer"]');
      await watchPrintEvents(page);
      expect(await page.locator(".ds-root").count(), "no Distill on this page").toBe(0);
      const pages = await pdfOf(page);

      const events = await page.evaluate(() => window.__t26.events);
      expect(events.map((e) => e.type)).toEqual(["beforeprint", "afterprint"]);
      for (const e of events)
        expect(e).toMatchObject({ marker: false, targets: [], copies: 0, portals: 0 });
      expect(await page.evaluate(() => window.__t26.markerEverSet)).toBe(false);

      const all = pages.map((p) => p.text).join("\n");
      expect(all).toContain("plain toolbar");
      expect(all).toContain("plain footer");
      const order = Array.from({ length: 40 }, (_, i) => all.indexOf(`host paragraph ${i + 1}`));
      expect(
        order.every((at) => at >= 0),
        "all 40 paragraphs are in the PDF",
      ).toBe(true);
      expect(order, "in page order").toEqual([...order].sort((a, b) => a - b));
      expect(all.indexOf("plain footer")).toBeGreaterThan(all.indexOf("host paragraph 40"));
      expect(all.indexOf("plain toolbar")).toBeLessThan(all.indexOf("host paragraph 1"));
      expect(all).not.toContain("ORD-");
      for (const [i, p] of pages.entries()) {
        expect(Math.abs(p.width - 595.28), `page ${i} width`).toBeLessThan(1);
        expect(Math.abs(p.height - 841.89), `page ${i} height`).toBeLessThan(1.5);
      }
    } finally {
      await context.close();
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// example-next: the two PDF paths of the library's own app (E2E_NEXT=1; the config's webServer serves it on NEXT_PORT)
// ---------------------------------------------------------------------------------------------------------------

const nextBase = `http://localhost:${nextPort}`;
// samples/clean/monthly-report.json: block titles are the stable text (meta.title is not rendered inside the root).
const NEXT_BARS = "月次売上";
const NEXT_LINE = "MRR 推移";
const NEXT_TABLE_TITLE = "受注明細";
const NEXT_HEADER = "受注ID顧客プラン金額受注日時";
const NEXT_ROW = /^ORD-(\d{5})顧客 (\d+)(Starter|Pro|Enterprise)/;
const NEXT_PRINT_ROWS = 500; // `print.maxRows` of the sample's orders table; the resolver has 1200 rows
const NEXT_OMITTED = 700;

/** Whole-report assertions of the example-next PDFs (direct and button): A4, the report text, no host chrome, the 500
 *  printed rows once each, the table header on every page that has rows, the omitted-rows line once, the chart marks. */
function expectNextReportPdf(pages: PdfPage[]) {
  // More than 8 pages: Skia nests its page tree, so this also exercises the tree walk of `parsePdf`.
  expect(pages.length, "the 500-row table needs many pages").toBeGreaterThan(8);
  for (const [i, p] of pages.entries()) {
    expect(Math.abs(p.width - 595.28), `page ${i} width ${p.width}pt`).toBeLessThan(1);
    expect(Math.abs(p.height - 841.89), `page ${i} height ${p.height}pt`).toBeLessThan(1.5);
  }
  const text = pages.map((p) => p.text).join("\n");
  for (const wanted of [NEXT_BARS, NEXT_LINE, NEXT_TABLE_TITLE])
    expect(text, `report text "${wanted}"`).toContain(wanted);
  expect(text, "host heading").not.toContain("Distill example");
  expect(text, "host print button").not.toContain("印刷 / PDF");
  expect(text, "host button while preparing").not.toContain("準備中");

  const rows = pages.flatMap((p, pageIndex) =>
    p.lines.flatMap((line) =>
      NEXT_ROW.test(line.text) ? [{ pageIndex, ...line, id: NEXT_ROW.exec(line.text)![1]! }] : [],
    ),
  );
  expect(rows, `${NEXT_PRINT_ROWS} order rows printed (print.maxRows)`).toHaveLength(
    NEXT_PRINT_ROWS,
  );
  expect(new Set(rows.map((r) => r.id)).size, "each row exactly once").toBe(NEXT_PRINT_ROWS);
  expect(
    rows.map((r) => r.id),
    "table order",
  ).toEqual(Array.from({ length: NEXT_PRINT_ROWS }, (_, i) => String(10000 + i)));
  for (const row of rows)
    expect(
      row.y,
      `${row.text} baseline within the content height of page ${row.pageIndex}`,
    ).toBeLessThanOrEqual(PAGE_STRIDE);

  const rowPages = [...new Set(rows.map((r) => r.pageIndex))];
  expect(rowPages.length, "the table spans many pages").toBeGreaterThan(8);
  expect(occurrences(pages, NEXT_HEADER), "one table header on every page that has rows").toEqual(
    rowPages,
  );
  const omitted = occurrences(pages, `他 ${NEXT_OMITTED} 件`);
  expect(omitted, "the omitted-rows line appears once").toHaveLength(1);
  expect(omitted[0]!, "after the rows").toBeGreaterThanOrEqual(Math.max(...rowPages));
  expectChartMarks(pages, [NEXT_BARS], NEXT_LINE);
}

/** Decision 1 on the Next paths: every chart box lies inside the A4 content box of the print tree. */
function expectChartsInsideContentBox(g: Awaited<ReturnType<typeof printGeometry>>) {
  expect(Math.abs(g.root.width - CONTENT_PX), `print tree ${g.root.width}px vs 186mm`).toBeLessThan(
    1,
  );
  expect(g.charts.length, "bar, line and the selected area chart").toBeGreaterThanOrEqual(3);
  for (const [i, c] of g.charts.entries()) {
    expect(c.painted, `chart ${i} painted`).toBeGreaterThan(0);
    expect(c.left, `chart ${i} left`).toBeGreaterThanOrEqual(g.root.left - 0.5);
    expect(c.right, `chart ${i} right`).toBeLessThanOrEqual(g.root.right + 0.5);
  }
  expect(g.scrollWidth, "no horizontal overflow").toBeLessThanOrEqual(g.clientWidth + 0.5);
}

test.describe("example-next /print (direct target=print)", () => {
  test.skip(!process.env.E2E_NEXT, "set E2E_NEXT=1 to run against apps/example-next");
  test.describe.configure({ mode: "serial", timeout: 180_000 });
  let context: BrowserContext;
  let page: Page;
  let pages: PdfPage[];

  test.beforeAll(async ({ browser }) => {
    ({ context, page } = await newPage(browser, nextBase));
    await page.goto("/print", { waitUntil: "domcontentloaded" });
    await expect(page.locator(READY)).toHaveCount(1, { timeout: 120_000 });
    pages = await pdfOf(page);
  });
  test.afterAll(async () => {
    await context?.close();
  });

  test("the PDF is the A4 report: 500 whole rows, repeated header, omitted-rows line, chart marks", async () => {
    await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-errors", "0");
    expectNextReportPdf(pages);
  });

  test("the report is the only thing printed; charts stay inside the A4 content box", async () => {
    // example-next/print has no host chrome at all (the page is just the renderer), so "host UI hidden" can only be
    // checked as: nothing but the report is displayed, and the marker is set.
    expect(await page.locator(PRINTING).count(), "target=print sets the marker").toBe(1);
    await page.emulateMedia({ media: "print" });
    await frames(page);
    expect(await visibleHostElements(page), "nothing but the report is displayed").toEqual([]);
    const g = await printGeometry(page, "[data-distill-root]");
    expectChartsInsideContentBox(g);
    await page.emulateMedia({ media: null });
  });
});

test.describe("example-next / (button print)", () => {
  test.skip(!process.env.E2E_NEXT, "set E2E_NEXT=1 to run against apps/example-next");
  test.describe.configure({ mode: "serial", timeout: 180_000 });
  let context: BrowserContext;
  let page: Page;
  let pages: PdfPage[];
  let during: { marker: boolean; copies: number; buttonDisabled: boolean };
  let hostVisible: string[];
  let geometry: Awaited<ReturnType<typeof printGeometry>>;
  let events: Window["__t26"]["events"];

  test.beforeAll(async ({ browser }) => {
    ({ context, page } = await newPage(browser, nextBase));
    // As apps/example-next/scripts/print-pdf.mjs: a focus / visibilitychange after the return-gate grace period (500 ms)
    // would end the run before page.pdf() captures. Only the events aimed at the window / document themselves are stopped.
    await context.addInitScript(() => {
      window.addEventListener(
        "focus",
        (e) => e.target === window && e.stopImmediatePropagation(),
        true,
      );
      document.addEventListener(
        "visibilitychange",
        (e) => e.target === document && e.stopImmediatePropagation(),
        true,
      );
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator(READY)).toHaveCount(1, { timeout: 120_000 });
    await watchPrintEvents(page);
    await page.getByTestId("print-button").click();
    await expect
      .poll(() => page.evaluate(() => window.__t26.calls.length), { timeout: 60_000 })
      .toBe(1);
    // The dialog is "open": the marker and the ready copy are there. Measure before the PDF (its afterprint cleans up).
    during = await page.evaluate(() => ({
      marker: document.documentElement.hasAttribute("data-distill-printing"),
      copies: document.querySelectorAll("[data-distill-print-copy]").length,
      buttonDisabled: (document.querySelector("[data-testid=print-button]") as HTMLButtonElement)
        .disabled,
    }));
    await page.emulateMedia({ media: "print" });
    await frames(page);
    hostVisible = await visibleHostElements(page);
    geometry = await printGeometry(page, "[data-distill-print-copy]");
    await page.emulateMedia({ media: null });
    pages = await pdfOf(page);
    events = await page.evaluate(() => window.__t26.events);
  });
  test.afterAll(async () => {
    await context?.close();
  });

  test("window.print() ran inside the marker on a ready copy", async () => {
    const [call] = await page.evaluate(() => window.__t26.calls);
    expect(call).toMatchObject({ marker: true, copyReady: "true", copies: 1, portals: 1 });
    expect(during).toEqual({ marker: true, copies: 1, buttonDisabled: true });
  });

  test("the PDF is the print copy: A4, 500 whole rows, repeated header, omitted-rows line, chart marks, no host chrome", async () => {
    expectNextReportPdf(pages);
    const text = pages.map((p) => p.text).join("\n");
    expect(
      text.split(NEXT_TABLE_TITLE).length - 1,
      "the screen tree is hidden too: the report is printed once",
    ).toBe(1);
  });

  test("only the copy is displayed; charts stay inside the A4 content box", async () => {
    expect(hostVisible, "host heading, button and the screen tree are hidden in print").toEqual([]);
    expectChartsInsideContentBox(geometry);
  });

  test("page.pdf() afterprint cleans up marker, copy and portal; the button is enabled again", async () => {
    expect(events.map((e) => e.type)).toEqual(["beforeprint", "afterprint"]);
    expect(events[0], "beforeprint is ignored under the marker").toMatchObject({
      marker: true,
      copies: 1,
      portals: 1,
    });
    await expect(page.locator("[data-distill-print-copy]")).toHaveCount(0);
    await expect(page.locator("[data-distill-print-portal]")).toHaveCount(0);
    await expect(page.locator(PRINTING)).toHaveCount(0);
    await expect(page.getByTestId("print-button")).toBeEnabled();
    expect(await page.evaluate(() => window.__t26.calls.length), "exactly one window.print()").toBe(
      1,
    );
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Print palette (decision 2) and print screenshots. The palette describe always runs (a DOM assertion, no baseline);
// only the `print screenshots` describe below is gated by E2E_BASELINES=1.
// ---------------------------------------------------------------------------------------------------------------

/** What the print palette looks like: text and background colours of the report root and of its first block. */
const colours = (page: Page) =>
  page.evaluate(() => {
    const root = document.querySelector("[data-distill-root]") as HTMLElement;
    const block = root.querySelector("[data-distill-block]") as HTMLElement;
    const style = (el: HTMLElement) => ({
      color: getComputedStyle(el).color,
      background: getComputedStyle(el).backgroundColor,
    });
    return { root: style(root), block: style(block) };
  });

test.describe("print palette (decision 2)", () => {
  test("theme=shadcn on a dark shadcn host: under print the report uses the light default palette", async ({
    browser,
    baseURL,
  }) => {
    const { context, page } = await newPage(browser, baseURL);
    try {
      // Reference: the default theme under print.
      await page.goto("/e2e-print.html?fixture=pdf-direct");
      await expect(page.locator(READY)).toHaveCount(1, { timeout: 30_000 });
      await page.emulateMedia({ media: "print" });
      await frames(page);
      const light = await colours(page);

      await page.goto("/e2e-print.html?fixture=pdf-direct&theme=shadcn");
      await expect(page.locator(READY)).toHaveCount(1, { timeout: 30_000 });
      await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-ds-theme", "shadcn");
      await page.emulateMedia({ media: "screen" });
      await frames(page);
      const screen = await colours(page);
      // Non-vacuous: on screen the host variables do reach the report (text colour and background differ).
      expect(
        screen.root.color,
        "shadcn text colour on screen differs from the light default",
      ).not.toBe(light.root.color);
      expect(
        screen.root.background,
        "shadcn background on screen differs from the light default",
      ).not.toBe(light.root.background);
      expect(light.root.background, "the light default root background is painted").not.toBe(
        "rgba(0, 0, 0, 0)",
      );

      await page.emulateMedia({ media: "print" });
      await frames(page);
      expect(
        await colours(page),
        "under print the shadcn colours are replaced by the light default palette",
      ).toEqual(light);
    } finally {
      await context.close();
    }
  });
});

// Gated by E2E_BASELINES=1, like render.spec.ts. No baseline is committed in this phase (the user reviews them on the
// PR); they are darwin-only (`-chromium-darwin`), generated with
// `E2E_BASELINES=1 ... playwright test tests/print.spec.ts --update-snapshots`.
test.describe("print screenshots", () => {
  test.skip(
    !process.env.E2E_BASELINES,
    "print screenshots run only with E2E_BASELINES=1 (see render.spec.ts)",
  );
  test.describe.configure({ timeout: 90_000 });

  /** A page of its own with the viewport fixed by `newPage`; the print media is emulated by the test itself. */
  async function shoot(
    browser: Browser,
    baseURL: string | undefined,
    body: (page: Page) => Promise<void>,
  ) {
    const { context, page } = await newPage(browser, baseURL);
    try {
      await body(page);
    } finally {
      await context.close();
    }
  }

  test("direct target=print report (pdf-direct), ready after the 2 s resolver", async ({
    browser,
    baseURL,
  }) => {
    await shoot(browser, baseURL, async (page) => {
      await page.goto("/e2e-print.html?fixture=pdf-direct");
      await expect(page.locator(READY)).toHaveCount(1, { timeout: 30_000 });
      await page.emulateMedia({ media: "print" });
      await frames(page);
      await expect(page).toHaveScreenshot("print-direct.png", {
        fullPage: true,
        animations: "disabled",
      });
      await page.emulateMedia({ media: null });
    });
  });

  test("button print: the offscreen copy while the run is open (pdf-button)", async ({
    browser,
    baseURL,
  }) => {
    await shoot(browser, baseURL, async (page) => {
      await page.goto("/e2e-print.html?fixture=pdf-button");
      await expect(page.locator(READY)).toHaveCount(1, { timeout: 30_000 });
      await page.locator("#print-button").click();
      await expect
        .poll(() => page.evaluate(() => window.__t26.calls.length), { timeout: 30_000 })
        .toBe(1);
      await page.emulateMedia({ media: "print" });
      await frames(page);
      // No page.pdf() here: its afterprint would end the run. The copy is the only thing displayed.
      expect(await visibleHostElements(page)).toEqual([]);
      await expect(page).toHaveScreenshot("print-button-copy.png", {
        fullPage: true,
        animations: "disabled",
      });
      // --update-snapshots would save whatever is on screen: the run must still have been open for the whole shot.
      await expect(page.locator(PRINTING)).toHaveCount(1);
      await expect(page.locator("[data-distill-print-copy]")).toHaveCount(1);
      expect(
        await page.evaluate(() => window.__t26.calls.length),
        "still the one window.print()",
      ).toBe(1);
      await page.emulateMedia({ media: null });
    });
  });

  test("Ctrl+P with Distill on the page: the host stays, the report is redrawn from the snapshot (css-host-ctrlp)", async ({
    browser,
    baseURL,
  }) => {
    await shoot(browser, baseURL, async (page) => {
      await page.goto("/e2e-print.html?fixture=css-host-ctrlp");
      await expect(page.locator(READY)).toHaveCount(1, { timeout: 30_000 });
      await page.emulateMedia({ media: "print" });
      // What the browser does for Ctrl+P: beforeprint swaps in the print tree (committed synchronously).
      await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
      await page.waitForFunction(
        () => document.querySelectorAll("svg.recharts-surface").length === 4,
      );
      await frames(page);
      await expect(page).toHaveScreenshot("print-ctrlp-host.png", {
        fullPage: true,
        animations: "disabled",
      });
      await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
      await page.emulateMedia({ media: null });
    });
  });

  test("theme=shadcn on a dark shadcn host (pdf-direct)", async ({ browser, baseURL }) => {
    await shoot(browser, baseURL, async (page) => {
      await page.goto("/e2e-print.html?fixture=pdf-direct&theme=shadcn");
      await expect(page.locator(READY)).toHaveCount(1, { timeout: 30_000 });
      await page.emulateMedia({ media: "print" });
      await frames(page);
      await expect(page).toHaveScreenshot("print-direct-shadcn.png", {
        fullPage: true,
        animations: "disabled",
      });
      await page.emulateMedia({ media: null });
    });
  });
});
