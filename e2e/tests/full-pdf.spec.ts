// Every document in samples/clean and samples/edge x 3 modes, printed through the three print paths, and the PDF
// inspected (m10.md 3.2). Long, so opt-in: E2E_FULL=1. What must be on paper comes from the document JSON
// (fixtures/expected-print.ts), not from the output.
//
// A text of the document is looked for anywhere in the PDF, so that alone cannot tell which block printed it. Table
// rows, total and subtotal rows and the numbers of KPI tiles are therefore counted: their texts, joined row by row and
// cell by cell, must occur at least as often as the document has rows that contain them. Counting single cells would
// mean nothing (`80` is inside other numbers). The higher of two counts is taken: in paint order, which keeps a wrapped
// cell whole, and in printed lines, which puts a value that is painted later (a data bar's) back in its row.
//
// Rows and group headings must also print in the document's order (orderViolations). That places only what is found
// exactly as often as the document has it. Rows that something else prints too are not placed, so their order is not
// checked: in these samples `clean/m3-tables` `detailed` and `no-csv`, and the 12-row `revenue-table`. A resolver's
// table has the order the print page's resolver serves (it ignores the sort).
//
// Not seen: a row lost while the same run of texts is printed elsewhere by something that is not expected here (a chart
// label, a markdown table); the order of the rows named above and of equal rows; content that should not be printed,
// other than what differs between the paths.
import { expect, test } from "@playwright/test";
import { EVERY_SAMPLE, FULL, readSample } from "../fixtures/all-samples.ts";
import { expectedPrint, squashText, urlRowsOf, type Expected } from "../fixtures/expected-print.ts";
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
/** The note Ctrl+P adds under a resolver's table: only the loaded rows print (all of them here, and counted). */
const LOADED_ONLY = [
  "Only loaded rows are printed. Use the print button to print all rows",
  "読み込み済みの行だけを印刷しています。全件は印刷ボタンから印刷してください",
].map(squashText);
/** The PDF reader does not see the order of right-to-left text. */
const UNREADABLE = /\p{Script=Arabic}/u;

/**
 * Declared cuts, by the README: what may be missing on paper. Everything else of these documents is still required.
 * - Slides: a block that is taller than a slide is cut at its edge (README, slides "分け方"; m4.md 3.1). The first
 *   text of each such block must still print.
 */
const CUT_ON_SLIDES: Record<string, RegExp> = {
  "clean/m4-slides": /^markdown#sl-long$/,
  "clean/section-print-many": /^markdown#long-notes$/,
  // One block of each is higher than a slide whatever the layout.
  "edge/slides-overflow": /^(markdown#(text-long|covered-long)|table#minimum-repeat\[)/,
};
/**
 * Slides draw only the rows of a replica table that fit, then one line with the number of the others (README, slides
 * "分け方"; m6.md 3.2). How many fit is not in the document, so each such table is held to the relation: its header, its
 * first rows, then a line that counts all the rest.
 */
const ROWS_LEFT_OUT: Record<string, RegExp> = { "clean/m6-repeat-ref": /^table#by-plan\[/ };
/** A line of left-out rows, after `squashText` (the count before "morerows" runs into the cell before it). */
const LEFT_OUT_LINE = /morerows|他[\d,]+件/g;
/**
 * - A slide table keeps one line per row, so the long notes of the ten columns end in "…" there (README known limit
 *   23). A4 prints them whole.
 */
const CUT_ON_SLIDE_CELLS: Record<string, { table: RegExp; column: string }> = {
  "clean/table-features": { table: /^table#frozen /, column: "note" },
};
/**
 * Not printed on slides although the document asks for it: a documented limit (README, known limit 24).
 * - The slide table does not draw `rowDetail.print: "expanded"`.
 */
const MISSING_ON_SLIDES: Record<string, RegExp> = {
  "clean/m3-tables": /^table#detailed row \d+ detail /,
};

/** The text of one page in paint order, without the running footer of the margin boxes. */
const pageText = (page: PdfPage, marginBox: boolean): string =>
  squashText(
    page.runs
      .filter((r) => !marginBox || r.top <= BOX.bottom)
      .map((r) => r.text)
      .join(""),
  );

/** A page with no text in its body (a slide's `n / N` number is not body text) and nothing painted in a colour. */
const isBlank = (page: PdfPage, marginBox: boolean, slides: boolean): boolean =>
  bodyRows(page, marginBox).every((r) => slides && /^\d+\s*\/\s*\d+$/.test(r.text.trim())) &&
  page.paints.every((p) => p.colour.every((c) => c > 0.99));

const literal = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The pattern of the cells of one row; the cell at `cut` may end in "…" ("..." after NFKC). */
function rowSource(cells: string[], cut: number): string {
  return cells
    .map((c, i) => {
      const cell = squashText(c);
      if (i !== cut || cell.length < 3) return literal(cell);
      const beginnings = [];
      for (let n = cell.length - 1; n >= 2; n--) beginnings.push(literal(`${cell.slice(0, n)}...`));
      return `(?:${[literal(cell), ...beginnings].join("|")})`;
    })
    .join("");
}

/**
 * The rows and group headings of each table must print in the document's order, so that a row also stays under its own
 * group heading. An item is placed only when it is found exactly as often as the document has it: the n-th expected
 * instance is then the n-th one printed (two tables may show the same row). A row is found by its cells, a heading as a
 * printed line of its own. Both readings are checked: printed lines (top to bottom, page by page) and paint order (which
 * keeps a wrapped cell whole; it has no lines, so no headings).
 */
function orderViolations(
  sequences: { from: string; cells: string[]; cut: number }[],
  pages: PdfPage[],
  marginBox: boolean,
): string[] {
  const items = sequences.flatMap((s) => {
    const match = /^(.*?) (row \d+ of \d+|group .*)$/.exec(s.from);
    if (!match) return [];
    const heading = match[2]!.startsWith("group ");
    return [{ from: s.from, table: match[1]!, source: rowSource(s.cells, s.cut), heading }];
  });
  const lines = pages.flatMap((p) => bodyRows(p, marginBox).map((r) => squashText(r.text)));
  let length = 0;
  const starts = lines.map((line) => (length += line.length) - line.length);
  const readings = [
    { name: "printed lines", text: lines.join(""), headings: true },
    {
      name: "paint order",
      text: pages.map((p) => pageText(p, marginBox)).join(""),
      headings: false,
    },
  ];
  const out: string[] = [];
  const reported = new Set<string>();
  for (const reading of readings) {
    const found = new Map<string, number[]>();
    const taken = new Map<string, number>();
    const before = new Map<string, { from: string; at: number }>();
    for (const item of items) {
      if (item.heading && !reading.headings) continue;
      const key = `${item.heading} ${item.source}`;
      let at = found.get(key);
      if (at === undefined) {
        const whole = new RegExp(`^${item.source}$`);
        at = item.heading
          ? lines.flatMap((line, i) => (whole.test(line) ? [starts[i]!] : []))
          : [...reading.text.matchAll(new RegExp(item.source, "g"))].map((m) => m.index);
        found.set(key, at);
      }
      const nth = taken.get(key) ?? 0;
      taken.set(key, nth + 1);
      const instances = items.filter((o) => o.heading === item.heading && o.source === item.source);
      if (at.length !== instances.length) continue;
      const last = before.get(item.table);
      if (last && at[nth]! < last.at && !reported.has(item.table)) {
        reported.add(item.table);
        out.push(`out of order (${reading.name}): ${item.from} prints before ${last.from}`);
      }
      before.set(item.table, { from: item.from, at: at[nth]! });
    }
  }
  return out;
}

/**
 * Holds each table of `tables` to its drawn rows and left-out line, in paint order (which keeps the copies apart), and
 * returns what else must be on paper: the document without the rows that the line counts. A table that fails keeps all
 * its rows.
 */
function withoutLeftOutRows(expected: Expected, tables: RegExp, paint: string) {
  const violations: string[] = [];
  const blocks = [...new Set(expected.sequences.map((s) => s.from.split(" ")[0]!))].filter((b) =>
    tables.test(b),
  );
  const lines = paint.match(LEFT_OUT_LINE)?.length ?? 0;
  if (lines !== blocks.length)
    violations.push(`${lines} lines of left-out rows for ${blocks.length} tables`);
  const drawn = new Map<string, number>();
  let from = 0;
  for (const block of blocks) {
    const rows = expected.sequences.filter((s) => s.from.startsWith(`${block} row `));
    let text = squashText(
      expected.texts
        .filter((t) => t.from === `${block} header`)
        .map((t) => t.text)
        .join(""),
    );
    for (let kept = 1; kept < rows.length && !drawn.has(block); kept++) {
      text += squashText(rows[kept - 1]!.cells.join(""));
      const left = (rows.length - kept).toLocaleString("en-US");
      for (const line of [`${left} more rows`, `他 ${left} 件`]) {
        const whole = text + squashText(line);
        const at = paint.indexOf(whole, from);
        if (at < 0) continue;
        drawn.set(block, kept);
        from = at + whole.length;
      }
    }
    if (!drawn.has(block))
      violations.push(
        `${block}: no header, first rows and a line counting the rest of its ${rows.length} rows`,
      );
  }
  const printed = (entry: { from: string }) => {
    const [block, word, n] = entry.from.split(" ");
    return word !== "row" || Number(n) <= (drawn.get(block!) ?? Number.POSITIVE_INFINITY);
  };
  return {
    violations,
    expected: {
      ...expected,
      texts: expected.texts.filter(printed),
      sequences: expected.sequences.filter(printed),
    },
  };
}

function contentViolations(
  sample: string,
  printed: PrintedSample,
  document: Expected,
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
  const leftOut = slides ? ROWS_LEFT_OUT[sample] : undefined;
  const { expected, violations } = leftOut
    ? withoutLeftOutRows(document, leftOut, all)
    : { expected: document, violations: [] };
  const out: string[] = [...violations];
  const cutOnSlide = (from: string) => slides && CUT_ON_SLIDES[sample]?.test(from) === true;
  const cutCells = slides ? CUT_ON_SLIDE_CELLS[sample] : undefined;
  const cutText = (from: string) =>
    cutCells?.table.test(from) === true && from.endsWith(`, ${cutCells.column}`);
  /** Which cell of a row of `from` may be cut; -1 for none. */
  const cutAt = (from: string) => {
    if (!cutCells?.table.test(from) || !/ row \d+ of \d+$/.test(from)) return -1;
    const first = `${from.split(" ")[0]} row 1 of `;
    const keys = expected.texts.filter((t) => t.from.startsWith(first));
    return keys.findIndex((t) => t.from.endsWith(`, ${cutCells.column}`));
  };
  const missingOnSlide = (from: string) => slides && MISSING_ON_SLIDES[sample]?.test(from) === true;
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
      !(cutOnSlide(t.from) && firstOf.get(blockOf(t.from)) !== t) &&
      !has(t.text) &&
      !(cutText(t.from) && ellipsised(t.text)),
  );
  for (const t of missing.slice(0, 15)) out.push(`missing ${t.from}: "${t.text}"`);
  if (missing.length > 15) out.push(`... and ${missing.length - 15} more missing texts`);
  for (const t of expected.forbidden)
    if (has(t.text)) out.push(`hidden text printed ${t.from}: "${t.text}"`);

  // Rows and numbers, counted (see the top of this file). A declared cut cell may end in "…".
  const firstRow = new Map<string, Expected["sequences"][number]>();
  for (const s of expected.sequences)
    if (!firstRow.has(blockOf(s.from))) firstRow.set(blockOf(s.from), s);
  const sequences = expected.sequences
    .filter(
      (s) =>
        !s.cells.some((c) => UNREADABLE.test(c)) &&
        !missingOnSlide(s.from) &&
        !(cutOnSlide(s.from) && firstRow.get(blockOf(s.from)) !== s),
    )
    .map((s) => ({ ...s, full: squashText(s.cells.join("")), cut: cutAt(s.from) }));
  out.push(...orderViolations(sequences, printed.pages, marginBox));

  const short: string[] = [];
  const counted = new Set<string>();
  for (const s of sequences) {
    const source = rowSource(s.cells, s.cut);
    if (counted.has(source)) continue;
    counted.add(source);
    const pattern = new RegExp(source, "g");
    const want = sequences.filter(
      (o) => (s.cut >= 0 || o.cut < 0) && o.full.search(pattern) >= 0,
    ).length;
    const found = Math.max(all.match(pattern)?.length ?? 0, rows.match(pattern)?.length ?? 0);
    if (found < want)
      short.push(`${s.from}: "${s.cells.join(" | ")}" is printed ${found} of ${want} times`);
  }
  out.push(...short.slice(0, 15));
  if (short.length > 15) out.push(`... and ${short.length - 15} more rows or numbers`);

  printed.pages.forEach((page, i) => {
    if (isBlank(page, marginBox, slides)) out.push(`page ${i + 1} is blank`);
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
        !cutOnSlide(table.from)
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
      const urlRows = await urlRowsOf(doc);
      const print = async (path: PrintPath, query: Record<string, string> = {}) => {
        const context = await browser.newContext();
        const page = await context.newPage();
        const result = await printSample(page, {
          sample,
          path,
          query: { sample, mode, ...query },
        });
        await context.close();
        return result;
      };
      const printed = {} as Record<PrintPath, PrintedSample>;
      for (const path of PRINT_PATHS) {
        printed[path] = await print(path);

        // The button prints report mode unless the Renderer is in slides.
        const printMode = path === "button" && mode !== "slides" ? "report" : mode;
        const expected = expectedPrint(doc, printMode, urlRows);
        const cover = doc.report?.cover === true && hasMarginBox(path) && printMode !== "slides";
        if (cover) expected.texts.push({ from: "cover title", text: doc.meta.title });
        expect
          .soft(
            contentViolations(sample, printed[path], expected, path, printMode === "slides"),
            path,
          )
          .toEqual([]);
      }

      // The paths give the same text. Ctrl+P differs by design: no cover or table of contents, and a note under a table
      // of a resolver's dataset (LOADED_ONLY). The button prints report mode, so it is compared where the mode is report
      // or slides.
      const body = (path: PrintPath) => {
        const marginBox = hasMarginBox(path) && mode !== "slides";
        const skipPages =
          hasMarginBox(path) && mode !== "slides" && doc.report?.cover === true ? 1 : 0;
        let text = printed[path].pages
          .slice(skipPages)
          .map((p) => pageText(p, marginBox))
          .join("");
        if (path === "ctrlp") for (const note of LOADED_ONLY) text = text.replaceAll(note, "");
        return [...text].sort().join("");
      };
      if (mode !== "dashboard") expect.soft(body("button"), "button = direct").toBe(body("direct"));
      // A table of contents prints in report mode only.
      if (mode === "report" && doc.report?.toc) return;
      expect.soft(body("ctrlp"), "ctrlp = direct").toBe(body("direct"));
    });
  }
}
