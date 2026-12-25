// Minimal PDF text extractor for the print specs.
// There is no PDF library in the repo, so this is a small one built on node `zlib`: Skia/PDF writes every text run
// into a subsetted font with a ToUnicode CMap. It returns, per page, the media box, the text lines (with their
// position; `lines` as the stream says, `rows` with `q` / `Q` / `cm` applied, see e2e/spike-s4.md) and the colours that
// were actually painted (fill / stroke). The text is NFKC-normalised (Chromium maps
// some kanji to Kangxi radicals).
//
// Rows. A row's `left` and `top` are the `Tm` origin of its first run (the `1 0 0 -1 x y Tm` Skia writes before each
// line; moving them to the pen split rotated axis labels into several rows). Its `right` is where the pen ends: the
// parser follows `Td` steps and the glyph advances of every `Tj` / `TJ` string (the pen), and reads the advance of a
// code from the font itself: a simple (Type3) font's inline `/Widths` with `/FirstChar` and `/FontMatrix`, or the
// `/W` and `/DW` of the CID font behind a Type0 font (system fonts, 2-byte Identity-H glyph ids; a CID font with no
// `/W` uses `/DW` for every glyph). A font whose widths cannot be read (an indirect `/W` or `/DW`, no font dictionary) counts
// as zero wide, so its run ends where it starts. Limits: only the `Tm` form above, one text matrix per line, and a run
// in a font that is not in the page resources or has no ToUnicode CMap is skipped whole: it adds no text and does not
// move the pen.
import { inflateSync } from "node:zlib";

interface PdfObject {
  dict: string;
  stream?: Buffer;
}

export interface PdfLine {
  /** Left edge of the first run, in the content box (CSS px). */
  x: number;
  /** Baseline in the content box of its page (CSS px, top = 0). */
  y: number;
  text: string;
}

/** A text line placed by the full transform of the content stream (what `PdfLine.y` is not, for charts and margins). */
export interface PdfRow {
  /** Left edge of the first run (CSS px from the left of the page). */
  left: number;
  /**
   * Right edge of the right-most run: its start plus the advance of its glyphs (a simple font's `/Widths`, or the `/W`
   * of the CID font behind a Type0 font), CSS px from the left of the page. Exact to the glyph advances; a run in a
   * font whose widths cannot be read counts as zero wide, so there it is only the run's start.
   */
  right: number;
  /** Baseline, in CSS px from the TOP of the page (the physical position, margins included). */
  top: number;
  text: string;
}

export interface PdfPage {
  /** MediaBox size in PDF points. */
  width: number;
  height: number;
  lines: PdfLine[];
  /**
   * The same text placed with `q` / `Q` / `cm` applied, top to bottom, left to right: runs that share a `top` (to
   * 0.5px) are one row. Chart text and the page-margin text (`Internal n / N`) are only right here; `lines` is the
   * older reading that ignores `cm` and stays as it is for the specs that rely on it.
   */
  rows: PdfRow[];
  /**
   * The text runs in the order of the content stream (NFKC), each with its baseline like `PdfRow.top`. Chromium paints
   * one block after another, so a wrapped paragraph stays whole here even beside another column, which `rows` mixes.
   */
  runs: { text: string; top: number }[];
  /** Paint operations: the colour that was current when a path was filled or stroked. */
  paints: PdfPaint[];
  /** All lines, top to bottom, joined with "\n". */
  text: string;
}

export interface PdfPaint {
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
export const PAGE_STRIDE = 1032;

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

/** Glyph advances of a font: `em(code)` is the advance of one glyph code in em (multiply by the font size). */
export type FontWidths = (code: number) => number;

/**
 * The `/W` array of a CID font (`c [w1 w2 ...]` and `c1 c2 w` entries; unit 1/1000), with `/DW` (1000 if missing) for
 * the codes it does not list. A CID font with no `/W` key at all is not unreadable: PDF 32000 gives every glyph the
 * `/DW` width, so that is what it returns. `null` only when a `/W` or a `/DW` exists in a form this reader cannot
 * parse (an indirect `/W 12 0 R` or `/DW 12 0 R`): the font then counts as zero wide, as the doc comments say, and
 * not as 1 em per glyph.
 * `/W [` and `/W[` (no space) are both inline.
 * Exported for the fixture check (tests/fixtures-pdf.spec.ts) only.
 */
export function parseCidWidths(dict: string): FontWidths | null {
  // `/DW` is the key itself, not `/DW2` (a digit after it: the vertical default metrics). `/DW 12 0 R` is an indirect
  // reference to object 12, not a width of 12: unreadable, the same as an indirect `/W`.
  const dw = /\/DW(?![A-Za-z0-9])\s*([\d.]+)(\s+\d+\s+R(?![A-Za-z0-9]))?/.exec(dict);
  if (dw?.[2] !== undefined) return null;
  const fallback = Number(dw?.[1] ?? 1000);
  // `/W` is the key itself, not `/DW` (a `D` before it) or `/W2` (a digit after it).
  const key = /\/W(?![A-Za-z0-9])/.exec(dict);
  if (key === null) return () => fallback / 1000;
  const array = /^\s*\[/.exec(dict.slice(key.index + key[0].length));
  if (array === null) return null;
  const start = key.index + key[0].length + array[0].length - 1;
  const byCode = new Map<number, number>();
  const tokens = [...dict.slice(start).matchAll(/\[|\]|-?[\d.]+/g)].map((m) => m[0]);
  let depth = 0;
  const flat: (number | number[])[] = [];
  let list: number[] = [];
  for (const token of tokens) {
    if (token === "[") {
      depth++;
      if (depth === 2) list = [];
    } else if (token === "]") {
      depth--;
      if (depth === 1) flat.push(list);
      if (depth === 0) break;
    } else if (depth === 2) list.push(Number(token));
    else flat.push(Number(token));
  }
  for (let i = 0; i < flat.length;) {
    const first = flat[i] as number;
    const second = flat[i + 1];
    if (Array.isArray(second)) {
      second.forEach((w, k) => byCode.set(first + k, w));
      i += 2;
    } else {
      const width = flat[i + 2] as number;
      for (let code = first; code <= (second as number); code++) byCode.set(code, width);
      i += 3;
    }
  }
  return (code) => (byCode.get(code) ?? fallback) / 1000;
}

/**
 * The glyph advances of a font dictionary: the inline `/Widths` of a simple font (Skia writes Type3 fonts for the
 * sample PDFs; the glyph-space unit is the `/FontMatrix`, 1/1000 for Type1 / TrueType), or the `/W` array and the
 * `/DW` default of the CID font behind a Type0 font (a system font Chromium embeds as TrueType, with 2-byte glyph
 * ids; with no `/W` every glyph has the `/DW` width, 1000 when `/DW` is missing too). `null` when neither can be
 * read (an indirect `/W` or `/DW`, no font dictionary): that font's runs then have no measured width, and a row's
 * `right` is a lower bound.
 */
function parseWidths(dict: string, objects: Map<number, PdfObject>): FontWidths | null {
  const list = /\/Widths \[([^\]]*)\]/.exec(dict)?.[1];
  if (list !== undefined) {
    const first = Number(/\/FirstChar (\d+)/.exec(dict)?.[1] ?? 0);
    const widths = list.trim().split(/\s+/).map(Number);
    const unit = Number(/\/FontMatrix \[\s*([-\d.eE]+)/.exec(dict)?.[1] ?? 0.001);
    return (code) => (widths[code - first] ?? 0) * unit;
  }
  const descendant = /\/DescendantFonts \[\s*(\d+) 0 R/.exec(dict)?.[1];
  const cid = descendant === undefined ? undefined : objects.get(Number(descendant))?.dict;
  return cid === undefined ? null : parseCidWidths(cid);
}

/** The operators the reader follows in a content stream: font, show text, `Tm`, `Td`, `cm`, `q` / `Q`. */
const OPERATORS =
  /\/(?<font>\w+) (?<size>[\d.]+) Tf|<(?<hex>[0-9a-fA-F]*)> Tj|\[(?<array>[^\]]*)\] TJ|1 0 0 -1 (?<tmx>[-\d.]+) (?<tmy>[-\d.]+) Tm|(?<cm>(?:-?[\d.]+ ){6})cm\b|(?<![\w/])(?<qq>[qQ])(?![\w])|(?<tdx>[-\d.]+) (?<tdy>[-\d.]+) Td\b/g;

type Rgb = [number, number, number];
type Matrix = [number, number, number, number, number, number];
/** A CSS px is 0.75 PDF points. */
const PT_PER_PX = 0.75;

/** `cm` concatenates: the new matrix applies first, then the current one (PDF 32000-1, 8.3.4). */
function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[1] * n[2],
    m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2],
    m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4],
    m[4] * n[1] + m[5] * n[3] + n[5],
  ];
}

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

export function parsePdf(buf: Buffer): PdfPage[] {
  const objects = parseObjects(buf);
  const kids = pageObjectIds(objects, buf.toString("latin1"));
  const cmaps = new Map<number, CMap | null>();
  const widths = new Map<number, FontWidths | null>();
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

    const runs: {
      x: number;
      y: number;
      left: number;
      top: number;
      right: number;
      text: string;
    }[] = [];
    let font: string | undefined;
    let size = 0;
    // `at` is the origin of the last `Tm`: what `lines` reads. `line` and `pen` follow the text-positioning
    // operators: `Tm` sets the line, `Td` moves it, and each shown string moves the pen along it. Skia writes one
    // `Td` per glyph run, so a run's own start and end come from the pen, not from `at`.
    let at = { x: 0, y: 0 };
    let line = { x: 0, y: 0 };
    let pen = { x: 0, y: 0 };
    // The current transform matrix [a b c d e f] and the saved ones (`q` / `Q`).
    let ctm: Matrix = [1, 0, 0, 1, 0, 0];
    // `q` saves the whole graphics state the reader follows (CTM, font and size: `Tf` belongs to it), `Q` restores it.
    const saved: { ctm: Matrix; font: string | undefined; size: number }[] = [];
    for (const op of stream.matchAll(OPERATORS)) {
      const g = op.groups ?? {};
      if (g.qq === "q") saved.push({ ctm, font, size });
      else if (g.qq === "Q") {
        const state = saved.pop();
        if (state) ({ ctm, font, size } = state);
      } else if (g.cm !== undefined)
        ctm = multiply(g.cm.trim().split(" ").map(Number) as Matrix, ctm);
      else if (g.font) {
        font = g.font;
        size = Number(g.size);
      } else if (g.tmx !== undefined) {
        at = { x: Number(g.tmx), y: Number(g.tmy) };
        line = at;
        pen = at;
      } else if (g.tdx !== undefined) {
        // Skia's `Tm` is `1 0 0 -1 x y`: a step up in text space is a step down in `y` here.
        line = { x: line.x + Number(g.tdx), y: line.y - Number(g.tdy) };
        pen = line;
      } else {
        const fontId = font === undefined ? undefined : fonts.get(font);
        if (fontId === undefined) continue;
        if (!cmaps.has(fontId)) {
          const dict = objects.get(fontId)?.dict ?? "";
          const toUnicode = refOf(dict, "ToUnicode");
          const cmap =
            toUnicode === undefined
              ? undefined
              : objects.get(toUnicode)?.stream?.toString("latin1");
          cmaps.set(fontId, cmap === undefined ? null : parseCMap(cmap));
          widths.set(fontId, parseWidths(dict, objects));
        }
        const cmap = cmaps.get(fontId);
        if (!cmap) continue;
        const metrics = widths.get(fontId) ?? null;
        const hexes =
          g.hex !== undefined
            ? [g.hex]
            : [...(g.array ?? "").matchAll(/<([0-9a-fA-F]*)>/g)].map((m) => m[1] ?? "");
        let text = "";
        let advance = 0;
        for (const hex of hexes)
          for (const code of hex.match(new RegExp(`.{${cmap.codeBytes * 2}}`, "g")) ?? []) {
            const n = parseInt(code, 16);
            text += cmap.map.get(n) ?? "?";
            if (metrics) advance += metrics(n) * size;
          }
        // `TJ` kerning: a number in the array moves the pen back by that many thousandths of the font size.
        for (const kern of (g.array ?? "").replaceAll(/<[0-9a-fA-F]*>/g, " ").matchAll(/-?[\d.]+/g))
          advance -= (Number(kern[0]) / 1000) * size;
        const [a, b, c, d, e, f] = ctm;
        pen = { x: pen.x + advance, y: pen.y };
        // `left` / `top` stay at the `Tm` origin: a rotated axis label is then one row, and the rows are the same ones
        // the specs have always read. Only `right` follows the pen.
        runs.push({
          x: at.x,
          y: at.y,
          left: (a * at.x + c * at.y + e) / PT_PER_PX,
          top: ((box[3] ?? 0) - (b * at.x + d * at.y + f)) / PT_PER_PX,
          right: (a * pen.x + c * pen.y + e) / PT_PER_PX,
          text,
        });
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
    const byRow = new Map<number, typeof runs>();
    for (const run of runs) {
      const key = Math.round(run.top * 2) / 2;
      byRow.set(key, [...(byRow.get(key) ?? []), run]);
    }
    const rows = [...byRow]
      .sort((x, y) => x[0] - y[0])
      .map(([top, parts]) => {
        const sorted = [...parts].sort((x, y) => x.left - y.left);
        return {
          left: sorted[0]?.left ?? 0,
          right: Math.max(...sorted.map((p) => p.right)),
          top,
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
      rows,
      runs: runs.map((r) => ({ text: r.text.normalize("NFKC"), top: r.top })),
      paints: parsePaints(stream),
      text: lines.map((l) => l.text).join("\n"),
    };
  });
}

/** The page numbers (0-based) on which `needle` occurs, once per occurrence. */
export const occurrences = (pages: PdfPage[], needle: string): number[] =>
  pages.flatMap((p, i) => p.lines.filter((l) => l.text.includes(needle)).map(() => i));
