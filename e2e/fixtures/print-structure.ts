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
// from the page top, left edge, and right edge = start + glyph advances), the colour of each fill and stroke. It
// does not see an image, text under `opacity < 1` (a
// Form XObject: a hidden legend label), or the order of Arabic text. Those checks read the DOM instead
// (`PrintFacts`: legend marks, charts, the x-axis labels of each chart, the images with their place, size, loaded
// state, alt text and caption), taken from the print tree itself; Arabic is checked by page, count and ASCII markers.
// The x labels
// (`xTickViolations`): each one whole inside its chart's svg and at least `TICK_GAP` from the next (the PDF reader
// joins one axis into a single row, so the check reads the DOM).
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
  /** Per chart: its svg and the x-axis labels it shows (hidden ones left out), in px like `charts` (`xTickViolations`). */
  xTicks: {
    svg: { left: number; right: number };
    labels: { left: number; right: number; text: string }[];
  }[];
  /**
   * The images (`<img>`) with their alt text and the caption of their `<figure>`; `left` / `right` in px like `charts`,
   * `height` the drawn height. `loaded`: the browser decoded the picture at print time (`complete && naturalWidth > 0`);
   * with `imageSizeViolations` it tells an image that prints from one that is in the tree but empty or collapsed.
   */
  images: {
    left: number;
    right: number;
    height: number;
    loaded: boolean;
    alt: string | null;
    caption: string | null;
  }[];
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
      xTicks: [...scope.querySelectorAll("svg.recharts-surface")].map((svg) => {
        const b = svg.getBoundingClientRect();
        // Recharts draws the labels of an axis in a group of their own (`recharts-xAxis-tick-labels`), not inside `.recharts-xAxis`.
        const labels = svg.querySelectorAll(".recharts-xAxis-tick-labels text");
        return {
          svg: { left: b.left, right: b.right },
          labels: [...labels]
            .filter((t) => getComputedStyle(t).visibility !== "hidden")
            .map((t) => {
              const r = t.getBoundingClientRect();
              return { left: r.left, right: r.right, text: (t.textContent ?? "").trim() };
            }),
        };
      }),
      images: [...scope.querySelectorAll("img")].map((img) => {
        const b = img.getBoundingClientRect();
        const caption = img.closest("figure")?.querySelector("figcaption")?.textContent;
        return {
          left: b.left,
          right: b.right,
          height: b.height,
          loaded: img.complete && img.naturalWidth > 0,
          alt: img.getAttribute("alt"),
          caption: caption === undefined || caption === null ? null : caption.trim(),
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

/** The space two printed x labels keep between them: the `TICK_GAP` of packages/react/src/blocks/chart/print-tick.tsx (a unit test keeps them equal). */
const TICK_GAP = 5;

/**
 * The x-axis labels of the drawn charts that are cut by their svg (`overflow: hidden`) or that come closer than
 * `TICK_GAP` to the label next to them (the component hides a label that would): what a reader loses on paper, read
 * from the DOM (the PDF text runs of one axis are joined into one row, see `checkStructure`). `[]` when every label
 * is whole and apart.
 */
export function xTickViolations(facts: PrintFacts): string[] {
  const found: string[] = [];
  const px = (n: number) => n.toFixed(1);
  facts.xTicks.forEach(({ svg, labels }, c) => {
    const sorted = [...labels].sort((a, b) => a.left - b.left);
    for (const l of sorted)
      if (l.left < svg.left - 0.5 || l.right > svg.right + 0.5)
        found.push(
          `chart ${c}: "${l.text}" ${px(l.left)}..${px(l.right)} leaves its svg ${px(svg.left)}..${px(svg.right)}`,
        );
    sorted.slice(1).forEach((l, i) => {
      const before = sorted[i]!;
      if (l.left - before.right < TICK_GAP)
        found.push(
          `chart ${c}: "${before.text}" is ${px(l.left - before.right)}px from "${l.text}" (${px(before.right)}..${px(l.left)}; at least ${TICK_GAP})`,
        );
    });
  });
  return found;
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

/** The smallest side an image a reader can see is drawn with, in px. A 1px box is a picture nobody gets. */
export const MIN_IMAGE_SIDE = 16;

/** The images drawn narrower or lower than `MIN_IMAGE_SIDE`. `[]` when every image can be seen. */
export function imageSizeViolations(images: PrintFacts["images"]): string[] {
  return images.flatMap(({ left, right, height, alt }) =>
    right - left < MIN_IMAGE_SIDE || height < MIN_IMAGE_SIDE
      ? [`image "${alt}" is drawn ${right - left}x${height}px (at least ${MIN_IMAGE_SIDE} a side)`]
      : [],
  );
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

/**
 * 12mm margins on A4, in CSS px: the content box, and the lowest baseline a body row may have inside it. The measured
 * extremes of the M3 samples on all three paths (e2e/spike-s4.md) are left 44.9, right 748.4, lowest baseline 1038;
 * the content box itself is 45.4 to 748.3, so `left` and `right` carry about 1.5px of slack.
 */
export const BOX = { left: 44, right: 750, top: 44, bottom: 1082 } as const;
/** Printed until the renderer's version is bumped to 0.3.0 (the samples ask for it). It is not content. */
const BANNER = /^This document needs Distill/;
/**
 * The running footer the margin boxes print on `button` and `direct` (page-style.ts): the page counter "n / N" bottom
 * right, and the document's confidentiality (free text) bottom left on the same baseline, about 1105. The reader
 * merges the runs of a baseline, so a footer row is any text followed by the counter ("Internal use only2 / 3",
 * "1 / 2"). A row is a footer only if it ALSO sits below the content box (`isMarginRow`): the same text higher up is
 * body text.
 */
const MARGIN_TEXT = /\d+\s*\/\s*\d+$/;
const squash = (s: string) => s.replace(/\s+/g, "");

/** Whether the path prints margin boxes (cover and page counter): `button` and `direct`; Ctrl+P prints the host's page. */
export const hasMarginBox = (path: PrintPath): boolean => path !== "ctrlp";

/**
 * A page footer: on a path that prints margin boxes, a row in the bottom margin (baseline below the content box) whose
 * text ends in the counter. Position alone would hide body text that spills into the margin from the box check, text
 * alone would hide body text that looks like a counter ("1 / 2" in a table); both together are the footer. What stays
 * unseen: body text that spills into the bottom margin AND ends in "n / N".
 */
const isMarginRow = (r: PdfRow, marginBox: boolean): boolean =>
  marginBox && r.top > BOX.bottom && MARGIN_TEXT.test(r.text);

/**
 * The rows of the report body of each page, top to bottom: no version banner and, where the path prints margin boxes
 * (`marginBox`: `hasMarginBox(path)`, required so that no caller forgets the Ctrl+P path), no page footer.
 */
export const bodyRows = (page: PdfPage, marginBox: boolean): PdfRow[] =>
  page.rows
    .filter((r) => !BANNER.test(r.text) && !isMarginRow(r, marginBox))
    .sort((a, b) => a.top - b.top || a.left - b.left);

export interface CheckOptions {
  /** The section headings as the screen shows them ("2 Open by default"), in order. Compared without whitespace. */
  headings: readonly string[];
  /** A4 size tolerance in PDF points (the page boxes of the three paths differ by about 1pt). */
  tolerance?: number;
  /** The path prints margin boxes (`hasMarginBox(path)`): the footer row in the bottom margin is not body text. Default true. */
  marginBox?: boolean;
}

export interface Violation {
  check: "page" | "box" | "heading-order" | "heading-last";
  detail: string;
}

/**
 * m3.md section 5, the checks that need no knowledge of the sample beyond its headings:
 * every page is A4; body text stays inside the content box (left edge, right edge, baseline; the right edge is the
 * row's right-most run, start plus the glyph advances of its font, see `PdfRow.right`); the headings print once each,
 * in the screen's order; a heading is never the last body row of its page. Returns what is wrong (empty when the
 * structure holds).
 *
 * The right edge is exact for fonts whose widths the reader knows (a simple font's `/Widths`, a CID font's `/W`: all
 * the text Chromium prints here); a run in any other font counts as zero wide, so for it only a start beyond the
 * right edge is caught. What the PDF can show is also limited by Chromium: the body is clipped at the content box and
 * a glyph is written whole only if it starts inside the clip, so overflow shows only as a glyph straddling the edge;
 * a layout that overflows the page sideways is shrunk to fit instead, and the row then ends at about 749 (inside the
 * 750 slack). The check does not see that case.
 */
export function checkStructure(pages: readonly PdfPage[], options: CheckOptions): Violation[] {
  const tolerance = options.tolerance ?? 1.5;
  const marginBox = options.marginBox ?? true;
  const out: Violation[] = [];
  if (pages.length === 0) out.push({ check: "page", detail: "no page" });
  for (const [i, p] of pages.entries()) {
    if (Math.abs(p.width - 595.28) > tolerance || Math.abs(p.height - 841.89) > tolerance)
      out.push({ check: "page", detail: `page ${i} is ${p.width} x ${p.height}pt, not A4` });
    for (const r of bodyRows(p, marginBox)) {
      // `right` of rotated text (a y-axis title) is its x, never behind `left` by more than a glyph: take the larger.
      const right = Math.max(r.left, r.right);
      if (r.left < BOX.left || right > BOX.right || r.top < BOX.top || r.top > BOX.bottom)
        out.push({
          check: "box",
          detail: `page ${i}: "${r.text}" spans ${r.left.toFixed(1)}..${right.toFixed(1)}, baseline ${r.top} (content box ${BOX.left}..${BOX.right}, ${BOX.top}..${BOX.bottom})`,
        });
    }
  }
  let cursor = -1;
  for (const heading of options.headings) {
    const hits = pages.flatMap((p, pageIndex) =>
      bodyRows(p, marginBox).flatMap((r, rowIndex) =>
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
    if (at.rowIndex === bodyRows(pages[at.pageIndex]!, marginBox).length - 1)
      out.push({
        check: "heading-last",
        detail: `"${heading}" is the last row of page ${at.pageIndex}`,
      });
  }
  return out;
}

/** The body text of every page, whitespace removed (where a line wraps depends on the fonts). */
export const printedText = (pages: readonly PdfPage[], marginBox: boolean): string =>
  squash(
    pages
      .map((p) =>
        bodyRows(p, marginBox)
          .map((r) => r.text)
          .join(""),
      )
      .join(""),
  );

/** The body rows of the whole document with their page, in reading order. */
export const flatRows = (pages: readonly PdfPage[], marginBox: boolean) =>
  pages.flatMap((p, page) => bodyRows(p, marginBox).map((r) => ({ page, ...r })));

/** sRGB channel (0..1, gamma-encoded) to linear light. */
const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** Rectangle fills below this relative luminance count as dark (see `darkFills`). */
export const DARK_LUMINANCE = 0.05;

/**
 * The dark rectangle fills (a background, a card, a muted or tone box): a fill of rectangles whose relative luminance
 * (WCAG: the sRGB channels linearised, then weighted 0.2126 / 0.7152 / 0.0722) is below `DARK_LUMINANCE`. Measured on
 * the M3 samples, light and dark colour scheme, button and Ctrl+P: the darkest rectangle fill of a print is the red
 * callout bar at 0.109, and the series blues, greens and ambers are 0.12 to 0.18. The dark theme's own fills are far
 * below: the muted #262626 (oklch 0.269) is 0.019, a tone background such as oklch(0.3 0.05 250) is about 0.03. Text
 * and icon glyphs are not rectangles (the 10,10,10 text colour is 0.003), so they are not counted.
 */
export const darkFills = (pages: readonly PdfPage[]) =>
  pages.flatMap((p, page) =>
    p.paints.flatMap((q) => {
      const [r, g, b] = q.colour;
      const luminance = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
      return q.kind === "fill" && q.rect && luminance < DARK_LUMINANCE
        ? [{ page, colour: q.colour }]
        : [];
    }),
  );
