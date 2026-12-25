// Every document in samples/clean and samples/edge x 3 modes, printed through the three print paths, and the PDF
// inspected (m10.md 3.2). Long, so opt-in: E2E_FULL=1. What must be on paper comes from the document JSON
// (fixtures/expected-print.ts), not from the output.
import { expect, test } from "@playwright/test";
import { EVERY_SAMPLE, FULL, readSample } from "../fixtures/all-samples.ts";
import { expectedPrint, squashText, type Expected } from "../fixtures/expected-print.ts";
import type { PdfPage } from "../fixtures/pdf.ts";
import {
  BOX,
  PRINT_PATHS,
  bodyRows,
  checkStructure,
  hasMarginBox,
  printSample,
  type PrintPath,
  type PrintedSample,
} from "../fixtures/print-structure.ts";

test.skip(!FULL, "long: run with E2E_FULL=1");
test.setTimeout(240_000);

const MODES = ["dashboard", "report", "slides"] as const;
/** The PDF reader does not see the order of right-to-left text. */
const UNREADABLE = /\p{Script=Arabic}/u;

/**
 * Declared cuts, by the README: what may be missing on paper. Everything else of these documents is still required.
 * - Slides: a block, or one row of repeat copies, that is taller than a slide is cut at its edge
 *   (README, slides "分け方"; m4.md 3.1). The first text of each such block must still print.
 */
const CUT_ON_SLIDES: Record<string, RegExp> = {
  "clean/m4-slides": /^markdown#sl-long$/,
  "clean/section-print-many": /^markdown#long-notes$/,
  "clean/m6-repeat-ref": /^table#by-plan\[/,
};
/**
 * - On A4 a table of 9 or more columns ends its cells in "…" (README known limit 23): a text of such a table may print
 *   as its beginning and "…". Ctrl+P prints at the host's width.
 */
const CUT_ON_A4: Record<string, RegExp> = { "clean/table-features": /^table#frozen / };

/** The text of one page in paint order, without the running footer of the margin boxes. */
const pageText = (page: PdfPage, marginBox: boolean): string =>
  squashText(
    page.runs
      .filter((r) => !marginBox || r.top <= BOX.bottom)
      .map((r) => r.text)
      .join(""),
  );

/** A page with no text in its body and nothing painted in a colour. */
const isBlank = (page: PdfPage, marginBox: boolean): boolean =>
  bodyRows(page, marginBox).length === 0 &&
  page.paints.every((p) => p.colour.every((c) => c > 0.99));

function contentViolations(
  sample: string,
  printed: PrintedSample,
  expected: Expected,
  path: PrintPath,
  slides: boolean,
) {
  const marginBox = hasMarginBox(path) && !slides;
  const texts = printed.pages.map((p) => pageText(p, marginBox));
  const all = texts.join("");
  const rows = squashText(
    printed.pages.flatMap((p) => bodyRows(p, marginBox).map((r) => r.text)).join(""),
  );
  const has = (text: string) => all.includes(squashText(text)) || rows.includes(squashText(text));
  const out: string[] = [];
  // Ctrl+P prints the rows the screen has loaded of a resolver's table, and not its omitted-rows count.
  const skip = (from: string) => path === "ctrlp" && expected.hasRef && from.startsWith("table#");
  const cutOnSlide = (from: string) => slides && CUT_ON_SLIDES[sample]?.test(from) === true;
  const cutOnA4 = (from: string) =>
    !slides && path !== "ctrlp" && CUT_ON_A4[sample]?.test(from) === true;
  /** A beginning of at least two characters, then the ellipsis ("..." after NFKC). */
  const ellipsised = (text: string) => {
    const full = squashText(text);
    for (let n = full.length - 1; n >= 2; n--) if (has(`${full.slice(0, n)}…`)) return true;
    return false;
  };
  const blockOf = (from: string) => from.split(" ")[0]!;
  const firstOf = new Map<string, Expected["texts"][number]>();
  for (const t of expected.texts)
    if (!firstOf.has(blockOf(t.from))) firstOf.set(blockOf(t.from), t);

  const missing = expected.texts.filter(
    (t) =>
      !UNREADABLE.test(t.text) &&
      !skip(t.from) &&
      !(cutOnSlide(t.from) && firstOf.get(blockOf(t.from)) !== t) &&
      !has(t.text) &&
      !(cutOnA4(t.from) && ellipsised(t.text)),
  );
  for (const t of missing.slice(0, 15)) out.push(`missing ${t.from}: "${t.text}"`);
  if (missing.length > 15) out.push(`... and ${missing.length - 15} more missing texts`);
  for (const t of expected.forbidden)
    if (has(t.text)) out.push(`hidden text printed ${t.from}: "${t.text}"`);

  printed.pages.forEach((page, i) => {
    if (isBlank(page, marginBox)) out.push(`page ${i + 1} is blank`);
  });

  const { charts, root } = printed.facts;
  if (charts.length < expected.charts.length)
    out.push(
      `${charts.length} charts drawn, ${expected.charts.length} expected (${expected.charts})`,
    );
  charts.forEach((c, i) => {
    if (c.painted === 0) out.push(`chart ${i} painted nothing`);
    if (!slides && (c.left < root.left - 1 || c.right > root.right + 1))
      out.push(
        `chart ${i} ${c.left}..${c.right} leaves the content box ${root.left}..${root.right}`,
      );
  });

  for (const table of expected.tables) {
    if (UNREADABLE.test(table.head)) continue;
    for (const cell of table.firstCells) {
      const needle = squashText(cell);
      const on = texts.flatMap((t, i) => (t.includes(needle) ? [i] : []));
      // Only a cell found on one page says which page its row is on.
      if (
        on.length === 1 &&
        !texts[on[0]!]!.includes(squashText(table.head)) &&
        !skip(table.from) &&
        !cutOnSlide(table.from) &&
        !cutOnA4(table.from)
      ) {
        out.push(
          `${table.from}: page ${on[0]! + 1} has row "${cell}" but no header "${table.head}"`,
        );
        break;
      }
    }
  }

  if (slides) {
    const numbers: string[] = [];
    printed.pages.forEach((page, i) => {
      if (Math.abs(page.width - 960) > 1.5 || Math.abs(page.height - 540) > 1.5)
        out.push(`page ${i + 1} is ${page.width} x ${page.height}pt, not 1280×720px`);
      for (const r of page.rows)
        if (r.left < 0 || Math.max(r.left, r.right) > 1281 || r.top < 0 || r.top > 721)
          out.push(
            `page ${i + 1}: "${r.text}" at ${r.left}..${r.right}, ${r.top} leaves the slide`,
          );
      const found = page.rows
        .map((r) => /(\d+)\s*\/\s*(\d+)$/.exec(r.text))
        .reverse()
        .find(Boolean);
      if (found) numbers.push(`${found[1]}/${found[2]}`);
      // The filter list and the version banner share one unnumbered page before slide 1.
      else if (i !== 0) out.push(`page ${i + 1} has no slide number`);
    });
    const want = numbers.map((_, i) => `${i + 1}/${numbers.length}`);
    if (numbers.join() !== want.join()) out.push(`slide numbers are ${numbers.join(" ")}`);
  } else {
    for (const v of checkStructure(printed.pages, { headings: [], marginBox }))
      out.push(`${v.check}: ${v.detail}`);
    printed.pages.forEach((page, i) => {
      // An entry of the table of contents is not a heading.
      if (/^(Contents|目次)$/.test(bodyRows(page, marginBox)[0]?.text.trim() ?? "")) return;
      const last = squashText(bodyRows(page, marginBox).at(-1)?.text ?? "");
      for (const h of expected.headings)
        if (last === squashText(h.text) || last.replace(/^[\d.]+/, "") === squashText(h.text))
          out.push(`heading "${h.text}" (${h.from}) is the last row of page ${i + 1}`);
    });
  }
  return out;
}

for (const sample of EVERY_SAMPLE) {
  const doc = readSample<any>(sample);
  for (const mode of MODES) {
    test(`${sample}: ${mode} prints what the document says`, async ({ browser }) => {
      const printed = {} as Record<PrintPath, PrintedSample>;
      for (const path of PRINT_PATHS) {
        const context = await browser.newContext();
        const page = await context.newPage();
        printed[path] = await printSample(page, { sample, path, query: { sample, mode } });
        await context.close();

        // The button prints report mode unless the Renderer is in slides.
        const printMode = path === "button" && mode !== "slides" ? "report" : mode;
        const expected = expectedPrint(doc, printMode);
        const cover = doc.report?.cover === true && hasMarginBox(path) && printMode !== "slides";
        if (cover) expected.texts.push({ from: "cover title", text: doc.meta.title });
        expect
          .soft(
            contentViolations(sample, printed[path], expected, path, printMode === "slides"),
            path,
          )
          .toEqual([]);
      }

      // The paths give the same text. Ctrl+P differs by design: no cover or table of contents, and only the loaded
      // rows of a resolver's table. The button prints report mode, so it is compared where the mode is report or slides.
      const body = (path: PrintPath) => {
        const marginBox = hasMarginBox(path) && mode !== "slides";
        const skipPages =
          hasMarginBox(path) && mode !== "slides" && doc.report?.cover === true ? 1 : 0;
        return [
          ...printed[path].pages
            .slice(skipPages)
            .map((p) => pageText(p, marginBox))
            .join(""),
        ]
          .sort()
          .join("");
      };
      if (mode !== "dashboard") expect.soft(body("button"), "button = direct").toBe(body("direct"));
      if (!expectedPrint(doc, mode).hasRef && !doc.report?.toc)
        expect.soft(body("ctrlp"), "ctrlp = direct").toBe(body("direct"));
    });
  }
}
