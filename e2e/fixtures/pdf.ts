// Minimal PDF text extractor for the print specs.
// There is no PDF library in the repo, so this is a small one built on node `zlib`: Skia/PDF writes every text run
// into a subsetted font with a ToUnicode CMap. It returns, per page, the media box, the text lines (with their
// position; `lines` as the stream says, `rows` with `q` / `Q` / `cm` applied, see e2e/spike-s4.md) and the colours that
// were actually painted (fill / stroke). The text is NFKC-normalised (Chromium maps
// some kanji to Kangxi radicals).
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

    const runs: { x: number; y: number; left: number; top: number; text: string }[] = [];
    let font: string | undefined;
    let at = { x: 0, y: 0 };
    // The current transform matrix [a b c d e f] and the saved ones (`q` / `Q`).
    let ctm: Matrix = [1, 0, 0, 1, 0, 0];
    const saved: Matrix[] = [];
    for (const op of stream.matchAll(
      /\/(\w+) [\d.]+ Tf|<([0-9a-fA-F]*)> Tj|\[([^\]]*)\] TJ|1 0 0 -1 ([-\d.]+) ([-\d.]+) Tm|((?:-?[\d.]+ ){6})cm\b|(?<![\w/])([qQ])(?![\w])/g,
    )) {
      if (op[7] === "q") saved.push(ctm);
      else if (op[7] === "Q") ctm = saved.pop() ?? ctm;
      else if (op[6] !== undefined)
        ctm = multiply(op[6].trim().split(" ").map(Number) as Matrix, ctm);
      else if (op[1]) font = op[1];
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
        const [a, b, c, d, e, f] = ctm;
        const deviceX = a * at.x + c * at.y + e;
        const deviceY = b * at.x + d * at.y + f;
        runs.push({
          ...at,
          left: deviceX / PT_PER_PX,
          top: ((box[3] ?? 0) - deviceY) / PT_PER_PX,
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
      paints: parsePaints(stream),
      text: lines.map((l) => l.text).join("\n"),
    };
  });
}

/** The page numbers (0-based) on which `needle` occurs, once per occurrence. */
export const occurrences = (pages: PdfPage[], needle: string): number[] =>
  pages.flatMap((p, i) => p.lines.filter((l) => l.text.includes(needle)).map(() => i));
