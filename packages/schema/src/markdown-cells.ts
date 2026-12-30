/**
 * How much a markdown text draws beyond its own length, read from the source: the cells of its
 * tables (a row gets a cell per column, however few it wrote) and the addresses its references
 * repeat. The renderer counts the parsed tree of one text; `parse` adds up the texts of a document
 * with this estimate, so that it needs no markdown parser. The estimate is never below what the
 * renderer draws, and may be above it: a table inside a code block counts too. Linear in the text.
 */
import { isLongerThan } from "./limits.ts";

/** The longest markdown text that is parsed, in code points. A longer one is shown undecorated. */
export const MARKDOWN_MAX_CODE_POINTS = 20_000;

/** The most one text counts for, of cells and of addresses each: the renderer draws no more of it. */
export const MAX_CELLS_PER_TEXT = 10_000;
/** The characters of a repeated address that count as one cell. */
const CHARACTERS_PER_CELL = 100;

const isSpace = (char: string | undefined) => char === " " || char === "\t";

/** Whether nothing but spaces and block quote markers is on a line: it ends a table. */
function isBlank(line: string): boolean {
  for (const char of line) if (!isSpace(char) && char !== ">") return false;
  return true;
}

/** The columns a line declares as the delimiter row of a table; 0 when it cannot be one. */
function declaredColumns(line: string): number {
  let start = 0;
  while (isSpace(line[start]) || line[start] === ">") start += 1;
  let columns = 0;
  let dashed = false;
  for (let index = start; index < line.length; index += 1) {
    const char = line[index];
    if (char === "|") dashed = false;
    else if (char === "-") {
      if (!dashed) columns += 1;
      dashed = true;
    } else if (char !== ":" && !isSpace(char)) return 0;
  }
  return columns;
}

function tableCells(lines: readonly string[]): number {
  let cells = 0;
  /** The most columns declared since the last blank line. */
  let columns = 0;
  for (const line of lines) {
    if (isBlank(line)) {
      columns = 0;
      continue;
    }
    // The delimiter row draws nothing itself: what it adds is the header, the line before it.
    columns = Math.max(columns, declaredColumns(line));
    cells += columns;
  }
  return cells;
}

/** For each index of `source`, the first index from there on that `matches`, or the length. */
function nextIndex(source: string, matches: (index: number) => boolean): Int32Array {
  const next = new Int32Array(source.length + 1).fill(source.length);
  for (let index = source.length - 1; index >= 0; index -= 1)
    next[index] = matches(index) ? index : (next[index + 1] as number);
  return next;
}

/** The characters of the longest definition (`[label]: address "title"`), with what is between. */
function longestDefinition(source: string, lines: readonly string[]): number {
  const escaped = new Uint8Array(source.length + 1);
  for (let index = 0; index < source.length; index += 1)
    if (source[index] === "\\" && !escaped[index]) escaped[index + 1] = 1;
  const closing = (char: string) =>
    nextIndex(source, (index) => source[index] === char && !escaped[index]);

  const blankStarts = new Set<number>();
  let offset = 0;
  for (const line of lines) {
    if (isBlank(line)) blankStarts.add(offset);
    offset += line.length + 1;
  }
  const blank = nextIndex(source, (index) => blankStarts.has(index));
  const lineEnd = nextIndex(source, (index) => source[index] === "\n");
  const wordEnd = nextIndex(source, (index) => isSpace(source[index]) || source[index] === "\n");
  /** Past the spaces, and past the block quote markers a new line opens with. */
  const pastPrefix = nextIndex(
    source,
    (index) => !isSpace(source[index]) && source[index] !== "\n" && source[index] !== ">",
  );
  const pastSpaces = nextIndex(source, (index) => !isSpace(source[index]));
  const pastGap = (index: number): number => {
    const end = pastSpaces[index] as number;
    return source[end] === "\n" ? (pastPrefix[end] as number) : end;
  };
  const angle = closing(">");
  const titles: Record<string, Int32Array> = {
    '"': closing('"'),
    "'": closing("'"),
    "(": closing(")"),
  };

  let longest = 0;
  for (let at = source.indexOf("]:"); at >= 0; at = source.indexOf("]:", at + 2)) {
    const start = at + 2;
    const address = pastGap(start);
    let end = wordEnd[address] as number;
    if (source[address] === "<") {
      const close = angle[address] as number;
      if (close < (lineEnd[address] as number)) end = close + 1;
    }
    const title = pastGap(end);
    const close = titles[source[title] ?? ""]?.[title + 1];
    if (close !== undefined && close < (blank[title] as number)) end = close + 1;
    longest = Math.max(longest, end - start);
  }
  return longest;
}

function repeatedCharacters(source: string, lines: readonly string[]): number {
  if (!source.includes("]:")) return 0;
  let references = 0;
  for (let at = source.indexOf("["); at >= 0; at = source.indexOf("[", at + 1)) references += 1;
  return references * longestDefinition(source, lines);
}

/** The cells `text` counts for: those of its tables, and one per 100 characters its references repeat. */
export function markdownCells(text: string): number {
  if (isLongerThan(text, MARKDOWN_MAX_CODE_POINTS)) return 0;
  const source = text.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
  const lines = source.split("\n");
  const repeated = Math.ceil(repeatedCharacters(source, lines) / CHARACTERS_PER_CELL);
  return Math.min(tableCells(lines), MAX_CELLS_PER_TEXT) + Math.min(repeated, MAX_CELLS_PER_TEXT);
}
