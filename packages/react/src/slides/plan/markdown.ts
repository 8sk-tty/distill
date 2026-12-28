// Estimated height of rendered markdown (classes in `blocks/markdown/index.tsx`). A text too heavy to
// parse (`tooHeavyToParse`) is drawn as plain text there, and is measured as such here.
import { highest } from "./extrema.ts";
import { tooHeavyToParse } from "../../blocks/markdown/limits.ts";
import {
  BODY_FONT_PX,
  BODY_LINE_PX,
  CODE_LINE_PX,
  CODE_PADDING_PX,
  MD_ROW_PX,
  SMALL_FONT_PX,
  SMALL_LINE_PX,
} from "./constants.ts";
import { textHeight } from "./text.ts";

/** One rendered element, with its vertical margins. */
interface Part {
  kind: "paragraph" | "heading" | "item" | "code" | "table";
  height: number;
  top: number;
  bottom: number;
}

const FENCE = /^(`{3,}|~{3,})/;
const HEADING = /^(#{1,6})\s/;
const ITEM = /^([-*+]\s|\d+[.)]\s)/;
const DELIMITER = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/;
/** Space between two items of one list. */
const ITEM_GAP_PX = 2;

function rowHeight(row: string, width: number): number {
  const cells = row.replace(/^\||\|$/g, "").split("|");
  const each = Math.floor(width / cells.length);
  const text = highest(
    cells.map((c) => textHeight([c.trim()], each, SMALL_FONT_PX, SMALL_LINE_PX)),
  );
  return MD_ROW_PX + text - SMALL_LINE_PX;
}

export interface MarkdownStyle {
  fontPx: number;
  linePx: number;
  /** The `headingsAsParagraph` variant (callouts). */
  headingsAsParagraph?: boolean;
}

const BODY: MarkdownStyle = { fontPx: BODY_FONT_PX, linePx: BODY_LINE_PX };

/** Two trailing spaces, or a backslash: the line ends here (`<br>`). */
const HARD_BREAK = /( {2}|\\)\r?$/;

function partsOf(markdown: string, width: number, style: MarkdownStyle): Part[] {
  const raw = markdown.split("\n");
  const hard = raw.map((l) => HARD_BREAK.test(l));
  const lines = raw.map((l, i) => (hard[i] ? l.replace(/\\\r?$/, "") : l).trim());
  const parts: Part[] = [];
  const body = (text: string) => textHeight([text], width, style.fontPx, style.linePx);
  /** The paragraph or list item that following lines continue; one segment per drawn line break. */
  let open: { part: Part; segments: string[]; broken: boolean; continued?: boolean } | undefined;
  /** Measures a continued paragraph once, when nothing more joins it: per line it would be quadratic. */
  const close = () => {
    if (open?.continued) open.part.height = open.segments.reduce((sum, s) => sum + body(s), 0);
    open = undefined;
  };
  const add = (kind: Part["kind"], height: number, top = 8, bottom = 8) => {
    close();
    const part = { kind, height, top, bottom };
    parts.push(part);
    return part;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const fence = FENCE.exec(line)?.[1];
    const level = style.headingsAsParagraph ? undefined : HEADING.exec(line)?.[1]!.length;
    if (fence) {
      // Every line up to the closing fence (or the end) is code, blank and "#" lines included.
      const code: string[] = [];
      for (i++; i < lines.length && !lines[i]!.startsWith(fence); i++) code.push(lines[i]!);
      add("code", CODE_PADDING_PX + textHeight(code, width, SMALL_FONT_PX, CODE_LINE_PX));
    } else if (line.includes("|") && DELIMITER.test(lines[i + 1] ?? "")) {
      let height = rowHeight(line, width);
      for (i += 2; i < lines.length && lines[i]!.includes("|"); i++)
        height += rowHeight(lines[i]!, width);
      i--;
      add("table", height);
    } else if (line === "") close();
    else if (level) {
      const bottom = level < 3 ? 8 : level === 3 ? 6 : 4;
      add("heading", body(line), level < 3 ? 16 : 12, bottom);
    } else if (ITEM.test(line) || !open) {
      const part = add(ITEM.test(line) ? "item" : "paragraph", body(line));
      open = { part, segments: [line], broken: hard[i]! };
    } else {
      if (open.broken) open.segments.push(line);
      else open.segments[open.segments.length - 1] += ` ${line}`;
      open.broken = hard[i]!;
      open.continued = true;
    }
  }
  close();
  return parts;
}

/** Margins between neighbours collapse; the first and last have none outside the block. */
export function markdownHeight(
  markdown: string,
  width: number,
  style: MarkdownStyle = BODY,
): number {
  // The parser is not run here, so a text that is too deep or rejected (also drawn plain) is not seen.
  if (tooHeavyToParse(markdown))
    return textHeight(markdown.split("\n"), width, style.fontPx, style.linePx);
  const parts = partsOf(markdown, width, style);
  return parts.reduce((sum, part, i) => {
    const prev = parts[i - 1];
    if (!prev) return part.height;
    const list = prev.kind === "item" && part.kind === "item";
    return sum + (list ? ITEM_GAP_PX : Math.max(prev.bottom, part.top)) + part.height;
  }, 0);
}
