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
/** Below the longest footnote label of the parser (999). A longer one counts as an address. */
const FOOTNOTE_LABEL_MAX = 900;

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

/** The index of the first character from `from` on that ends a run of `inside`. */
function runEnd(source: string, from: number, inside: (char: string) => boolean): number {
  let end = from;
  while (end < source.length && inside(source[end] as string)) end += 1;
  return end;
}

const isBlankChar = (char: string) => isSpace(char) || char === "\n";
/** Text that is over at the first `]` whatever surrounds it: no code, HTML, escape, cell or line. */
const isPlainText = (char: string) => !"[]\\`<>|\n".includes(char);
/** An address the parser reads to the first `)`. */
const isPlainAddress = (char: string) => char > " " && !"()[]\\`<>|\"'\u007F".includes(char);
const isFootnoteLabel = (char: string) => !isBlankChar(char) && !"[]\\".includes(char);

/** Whether `open` starts a line, after at most three spaces: more, and `[^1]:` may be an address. */
function startsLine(source: string, open: number): boolean {
  let start = open;
  while (open - start < 3 && source[start - 1] === " ") start -= 1;
  return start === 0 || source[start - 1] === "\n";
}

/**
 * The most references to a definition, and the closing brackets of the footnote definitions, which
 * give no address. A reference is counted at the `[` of the label it names. That is every `[`, but
 * those that cannot name one: an empty box, a footnote, and the text of an inline link. What is not
 * plainly one of these counts.
 */
function scanBrackets(source: string): { references: number; footnotes: ReadonlySet<number> } {
  const footnotes = new Set<number>();
  let references = 0;
  let calls = 0;
  /** `[ ^1]: address` and the like: a definition that `[^1]` names. */
  let caretDefinition = false;
  for (let open = source.indexOf("["); open >= 0; open = source.indexOf("[", open + 1)) {
    const first = runEnd(source, open + 1, (char) => isBlankChar(char) || char === ">");
    if (source[first] === "^") {
      const close = runEnd(source, first + 1, isFootnoteLabel);
      const label = close - first - 1;
      const footnote =
        first === open + 1 && source[close] === "]" && label > 0 && label <= FOOTNOTE_LABEL_MAX;
      if (!footnote) {
        caretDefinition = true;
        references += 1;
        continue;
      }
      calls += 1;
      if (source[close + 1] !== ":") continue;
      if (startsLine(source, open)) footnotes.add(close);
      else caretDefinition = true;
      continue;
    }
    if (source[runEnd(source, open + 1, isSpace)] === "]") continue;
    const close = runEnd(source, open + 1, isPlainText);
    // After a `]`, this is the label of a reference whose text came before.
    const inline =
      source[open - 1] !== "]" &&
      source.startsWith("](", close) &&
      source[runEnd(source, close + 2, isPlainAddress)] === ")";
    if (!inline) references += 1;
  }
  return { references: caretDefinition ? references + calls : references, footnotes };
}

/**
 * The characters of the longest definition (`[label]: address "title"`), with what is between.
 * `footnotes`: the closing brackets of labels that define a footnote instead.
 */
function longestDefinition(
  source: string,
  lines: readonly string[],
  footnotes: ReadonlySet<number>,
): number {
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
    if (footnotes.has(at)) continue;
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
  const { references, footnotes } = scanBrackets(source);
  return references === 0 ? 0 : references * longestDefinition(source, lines, footnotes);
}

/** The cells `text` counts for: those of its tables, and one per 100 characters its references repeat. */
export function markdownCells(text: string): number {
  if (isLongerThan(text, MARKDOWN_MAX_CODE_POINTS)) return 0;
  const source = text.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
  const lines = source.split("\n");
  const repeated = Math.ceil(repeatedCharacters(source, lines) / CHARACTERS_PER_CELL);
  return Math.min(tableCells(lines), MAX_CELLS_PER_TEXT) + Math.min(repeated, MAX_CELLS_PER_TEXT);
}
