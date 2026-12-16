// Print-structure fixtures (M3 S4 / X1, m3.md section 5): one M3 sample printed through each of the three print paths,
// and the structure checks on the PDF it gives. Used by tests/print-structure.spec.ts. `page.pdf()` is Chromium-only,
// so every caller stays on the chromium project.
//
// The three paths (apps/playground/src/e2e-print/m3-sample.tsx):
//   button  the screen tree plus a `useDistillPrint` button: the renderer prints an offscreen copy (cover, page
//           numbers in the margin boxes)
//   direct  `target="print"` mounted directly (cover, page numbers)
//   ctrlp   the screen tree alone; `page.pdf()` fires `beforeprint` on it, which is what Ctrl+P does. No cover and
//           no page numbers: the host's own page prints (ADR 0002)
//
// What the PDF reader sees, and what it does not (e2e/spike-s4.md): text and its place (`rows`: baseline in CSS px
// from the page top), the colour of each fill and stroke. It does not see an image, text under `opacity < 1` (a
// Form XObject: a hidden legend label), or the order of Arabic text. Those checks read the DOM instead
// (`PrintFacts`), taken from the print tree itself.
import type { Page } from "@playwright/test";
import { parsePdf, type PdfPage, type PdfRow } from "./pdf.ts";

export const PRINT_PATHS = ["button", "direct", "ctrlp"] as const;
export type PrintPath = (typeof PRINT_PATHS)[number];

export const PDF_OPTIONS = {
  format: "A4",
  preferCSSPageSize: true,
  printBackground: true,
} as const;

/** What the DOM of the print tree says at the moment the page is printed. */
export interface PrintFacts {
  /** Collapse buttons (`button[aria-expanded]`) in the print tree. */
  toggles: number;
  /** Edit buttons, forms and action rows in the print tree. */
  editUi: number;
  /** Section headings (`h2`..`h6` directly under a section), in document order. */
  headings: string[];
  /** The label of each legend entry that carries the "(hidden)" mark. */
  hiddenLegendLabels: string[];
  /** How many legend entries carry the mark. */
  hiddenMarks: number;
  /** The drawn charts, and the print root, in px (the box a chart must stay inside). */
  charts: { left: number; right: number; painted: number }[];
  root: { left: number; right: number };
}

declare global {
  interface Window {
    __printCalls?: number;
    __printFacts?: PrintFacts;
    __collectPrintFacts?: () => PrintFacts;
  }
}

/** Runs in the page (`page.evaluate`): installs `__collectPrintFacts` and keeps a `beforeprint` reading in `__printFacts`. */
function installFacts(): void {
  const collect = (): PrintFacts => {
    const root = document.querySelector<HTMLElement>(
      '.ds-root[data-distill-target="print"], [data-distill-root][data-distill-target="print"]',
    );
    const scope: ParentNode = root ?? document;
    const rect = root ? root.getBoundingClientRect() : { left: 0, right: 0 };
    const hidden = [...scope.querySelectorAll("[data-distill-legend-hidden]")];
    return {
      toggles: scope.querySelectorAll("button[aria-expanded]").length,
      editUi: scope.querySelectorAll(
        "[data-distill-edit-button], [data-distill-edit-form], [data-distill-edit-actions]",
      ).length,
      headings: [
        ...scope.querySelectorAll("[data-ds-section-level] > :is(h2, h3, h4, h5, h6)"),
      ].map((h) => (h.textContent ?? "").replace(/\s+/g, " ").trim()),
      hiddenLegendLabels: hidden.map((mark) => {
        const entry = mark.closest("[data-distill-legend-entry]");
        const own = mark.textContent ?? "";
        return (entry?.textContent ?? "").replace(own, "").replace(/\s+/g, " ").trim();
      }),
      hiddenMarks: hidden.length,
      charts: [...scope.querySelectorAll("svg.recharts-surface")].map((svg) => {
        const b = svg.getBoundingClientRect();
        return {
          left: b.left,
          right: b.right,
          painted: svg.querySelectorAll(
            ".recharts-bar-rectangle, .recharts-line-curve, .recharts-rectangle, path[fill]:not([fill='none']), path[stroke]",
          ).length,
        };
      }),
      root: { left: rect.left, right: rect.right },
    };
  };
  window.__collectPrintFacts = collect;
  // Added after the renderer's own `beforeprint` listener (the page is ready), so the print tree is already drawn.
  window.addEventListener("beforeprint", () => {
    window.__printFacts = collect();
  });
}

export interface PrintedSample {
  pages: PdfPage[];
  facts: PrintFacts;
}

export interface PrintOptions {
  sample: string;
  path: PrintPath;
  /** Extra URL parameters of the page (`hiddenSeries=`, `editable=1`, `variant=`, `dir=`...). */
  query?: Record<string, string>;
  /** Runs on the ready screen page before anything prints (click a legend entry, open a section...). */
  beforePrint?: (page: Page) => Promise<void>;
}

export const sampleUrl = ({ sample, path, query = {} }: Omit<PrintOptions, "beforePrint">) =>
  `/e2e-print.html?${new URLSearchParams({ fixture: "m3-sample", sample: `clean/${sample}`, path, ...query })}`;

/** Opens the sample on the path, waits until it is ready, presses the print button on `button`. Nothing is printed yet. */
export async function openSample(page: Page, options: PrintOptions): Promise<void> {
  await page.addInitScript(() => {
    window.__printCalls = 0;
    // The button path calls `window.print()`; the stub counts it, and the spec prints with `page.pdf()`.
    window.print = () => {
      window.__printCalls = (window.__printCalls ?? 0) + 1;
    };
  });
  await page.goto(sampleUrl(options));
  await page.waitForFunction(
    () => (window as unknown as { __printSample?: { ready: boolean } }).__printSample?.ready,
    null,
    { timeout: 30_000 },
  );
  await page.evaluate(installFacts);
  await options.beforePrint?.(page);
  if (options.path === "button") {
    await page.locator("#print-button").click();
    await page.waitForFunction(() => window.__printCalls === 1, null, { timeout: 60_000 });
  }
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
}

/** Prints the sample to a PDF through the path and reads it, with the print tree's DOM facts. */
export async function printSample(page: Page, options: PrintOptions): Promise<PrintedSample> {
  await openSample(page, options);
  // button / direct: the print tree stands now. ctrlp: it exists only during `beforeprint`, which `page.pdf()` fires.
  const before =
    options.path === "ctrlp" ? undefined : await page.evaluate(() => window.__collectPrintFacts!());
  const raw = await page.pdf(PDF_OPTIONS);
  const facts = before ?? (await page.evaluate(() => window.__printFacts!));
  return { pages: parsePdf(raw), facts };
}

// ---- the structure check (a pure function of the PDF reading) -----------------------------------------------------

/** 12mm margins on A4, in CSS px: the content box, and the lowest baseline a body row may have inside it. */
export const BOX = { left: 44, right: 750, top: 44, bottom: 1082 } as const;
/** The margin boxes ("Internal n / N") sit below the content box, at a baseline of about 1105. */
const MARGIN_TOP = 1090;
/** Printed until the renderer's version is bumped to 0.3.0 (the samples ask for it). It is not content. */
const BANNER = /^This document needs Distill/;
const squash = (s: string) => s.replace(/\s+/g, "");

/** The rows of the report body of each page, top to bottom: no margin box (page number), no version banner. */
export const bodyRows = (page: PdfPage): PdfRow[] =>
  page.rows
    .filter((r) => r.top < MARGIN_TOP && !BANNER.test(r.text))
    .sort((a, b) => a.top - b.top || a.left - b.left);

export interface CheckOptions {
  /** The section headings as the screen shows them ("2 Open by default"), in order. Compared without whitespace. */
  headings: readonly string[];
  /** A4 size tolerance in PDF points (the page boxes of the three paths differ by about 1pt). */
  tolerance?: number;
}

export interface Violation {
  check: "page" | "box" | "heading-order" | "heading-last";
  detail: string;
}

/**
 * m3.md section 5, the checks that need no knowledge of the sample beyond its headings:
 * every page is A4; body text stays inside the content box; the headings print once each, in the screen's order;
 * a heading is never the last body row of its page. Returns what is wrong (empty when the structure holds).
 */
export function checkStructure(pages: readonly PdfPage[], options: CheckOptions): Violation[] {
  const tolerance = options.tolerance ?? 1.5;
  const out: Violation[] = [];
  if (pages.length === 0) out.push({ check: "page", detail: "no page" });
  for (const [i, p] of pages.entries()) {
    if (Math.abs(p.width - 595.28) > tolerance || Math.abs(p.height - 841.89) > tolerance)
      out.push({ check: "page", detail: `page ${i} is ${p.width} x ${p.height}pt, not A4` });
    for (const r of bodyRows(p)) {
      if (r.left < BOX.left || r.left > BOX.right || r.top < BOX.top || r.top > BOX.bottom)
        out.push({
          check: "box",
          detail: `page ${i}: "${r.text}" at left ${r.left}, top ${r.top} is outside the content box`,
        });
    }
  }
  let cursor = -1;
  for (const heading of options.headings) {
    const hits = pages.flatMap((p, pageIndex) =>
      bodyRows(p).flatMap((r, rowIndex) =>
        squash(r.text) === squash(heading) ? [{ pageIndex, rowIndex, top: r.top }] : [],
      ),
    );
    if (hits.length !== 1) {
      out.push({ check: "heading-order", detail: `"${heading}" is printed ${hits.length} times` });
      continue;
    }
    const at = hits[0]!;
    const position = at.pageIndex * 10_000 + at.top;
    if (position <= cursor)
      out.push({ check: "heading-order", detail: `"${heading}" is out of order` });
    cursor = Math.max(cursor, position);
    if (at.rowIndex === bodyRows(pages[at.pageIndex]!).length - 1)
      out.push({
        check: "heading-last",
        detail: `"${heading}" is the last row of page ${at.pageIndex}`,
      });
  }
  return out;
}

/** The body text of every page, whitespace removed (where a line wraps depends on the fonts). */
export const printedText = (pages: readonly PdfPage[]): string =>
  squash(
    pages
      .map((p) =>
        bodyRows(p)
          .map((r) => r.text)
          .join(""),
      )
      .join(""),
  );

/** The body rows of the whole document with their page, in reading order. */
export const flatRows = (pages: readonly PdfPage[]) =>
  pages.flatMap((p, page) => bodyRows(p).map((r) => ({ page, ...r })));

/**
 * The dark rectangle fills (a background, a card): a fill of rectangles with relative luminance below 0.1. Measured on
 * the M3 samples (e2e/spike-s4.md): the darkest rectangle fill of a light print is a red callout bar at 0.23 and the
 * series blues are about 0.4; text and icon glyphs are not rectangles (the 10,10,10 text colour is 0.04), so they are
 * not counted.
 */
export const darkFills = (pages: readonly PdfPage[]) =>
  pages.flatMap((p, page) =>
    p.paints.flatMap((q) => {
      const [r, g, b] = q.colour;
      const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      return q.kind === "fill" && q.rect && luminance < 0.1 ? [{ page, colour: q.colour }] : [];
    }),
  );
