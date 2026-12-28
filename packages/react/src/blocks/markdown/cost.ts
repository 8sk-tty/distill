/**
 * Estimates, from the source alone and in linear time, of the two readings of the parser that grow
 * faster than the text: pairing emphasis delimiters, and looking for addresses written without link
 * syntax. Both count what is inside code too.
 */

/**
 * The most the parser may walk back to pair `*`, `_` and `~`, over all closing runs of a text,
 * counted in delimiter runs (other markup on the way counts too). Ordinary emphasis pairs with a run
 * close by and walks a step or a few.
 */
const MAX_EMPHASIS_STEPS = 1_500_000;
/**
 * The most characters the parser may read again while it looks for addresses: each start reads to
 * the end of its word, and a long run of punctuation is read once per character of it.
 */
const MAX_ADDRESS_STEPS = 3_000_000;

const LINE_END = /\r\n?|\n/;
const BLANK = /^[ \t]*$/;
/** An item that ends the paragraph before it, whatever that is: a bullet or `1.`, with text. */
const ITEM = /^ {0,3}(?:[-+*]|1([.)]))[ \t]+[^ \t]/;
/**
 * An item with any number: it ends a paragraph only right after an item of the same list, and only
 * when it is not indented as far as the text of that item.
 */
const NUMBERED_ITEM = /^( {0,3})(\d{1,9}[.)])[ \t]+[^ \t]/;
const TABLE_ROW = /^ {0,3}\|/;
const DELIMITER_CELL = /^[ \t]*:?-+:?[ \t]*$/;
/** An escaped backslash or pipe, or a pipe between two cells. */
const PIPES = /\\[\\|]|\|/g;
/**
 * A run of one delimiter, or a character of other markup: the parser walks over what that markup
 * makes too.
 */
const MARKUP = /\\[\s\S]|\*+|_+|~+|[\n\r`<>[\]()&!]/g;
/** What one character of other markup adds to a walk past it, in delimiter runs. */
const MARKUP_STEPS = 2;
const WHITESPACE = /\s/;
const PUNCTUATION = /[\p{P}\p{S}]/u;

/**
 * The kind of the character next to a run, as the parser sees it: by code unit, so half of an emoji
 * is neither a space nor punctuation. `NaN` is the end of the text.
 */
function kind(code: number): "space" | "punctuation" | "other" {
  if (Number.isNaN(code)) return "space";
  const character = String.fromCharCode(code);
  if (WHITESPACE.test(character)) return "space";
  return PUNCTUATION.test(character) ? "punctuation" : "other";
}

const isDelimiter = (code: number) => code === 0x2a || code === 0x5f || code === 0x7e;

interface Run {
  marker: string;
  length: number;
  /** What is left of it to pair. */
  left: number;
  opens: boolean;
  closes: boolean;
  /** How far into its paragraph it is, as a walk back counts it. */
  place: number;
}

/** The run at `at`, flanking as CommonMark and GFM define it. */
function delimiterRun(text: string, at: number, run: string, place: number): Run {
  const marker = run[0] as string;
  const previous = text.charCodeAt(at - 1);
  const next = text.charCodeAt(at + run.length);
  const before = kind(previous);
  const after = kind(next);
  let opens = after === "other" || (after === "punctuation" && before !== "other");
  let closes = before === "other" || (before === "punctuation" && after !== "other");
  if (marker !== "~") {
    opens ||= isDelimiter(next);
    closes ||= isDelimiter(previous);
  }
  if (marker === "_") {
    const open = opens;
    opens = open && (before !== "other" || !closes);
    closes = closes && (after !== "other" || !open);
  }
  // A run of more than two `~` is plain text.
  if (marker === "~" && run.length > 2) opens = closes = false;
  return { marker, length: run.length, left: run.length, opens, closes, place };
}

/** Whether a closing run can take an opening one. */
function pairs(opener: Run, closer: Run): boolean {
  if (opener.left === 0 || !opener.opens || opener.marker !== closer.marker) return false;
  if (closer.marker === "~") return opener.length === closer.length;
  return !(
    (opener.closes || closer.opens) &&
    closer.left % 3 !== 0 &&
    (opener.left + closer.left) % 3 === 0
  );
}

/** A line without the spaces and tabs at its end. Any other blank is part of a cell. */
function withoutTrailingBlanks(line: string): string {
  let end = line.length;
  while (end > 0 && (line[end - 1] === " " || line[end - 1] === "\t")) end -= 1;
  return line.slice(0, end);
}

/** The number of cells of a line that starts with a pipe. */
function cellCount(line: string): number {
  const row = withoutTrailingBlanks(line);
  const pipes = (row.match(PIPES) ?? []).filter((pipe) => pipe === "|").length;
  return /(?:^|[^\\])(?:\\\\)*\|$/.test(row) ? pipes - 1 : pipes;
}

/** Whether two lines at the start of a block open a table: as many delimiters as header cells. */
function opensTable(header: string, delimiters: string | undefined): boolean {
  if (delimiters === undefined || !TABLE_ROW.test(header) || !TABLE_ROW.test(delimiters))
    return false;
  const row = withoutTrailingBlanks(delimiters);
  const cells = row.replace(TABLE_ROW, "").replace(/\|$/, "").split("|");
  return cells.every((cell) => DELIMITER_CELL.test(cell)) && cells.length === cellCount(header);
}

/**
 * The texts that emphasis is paired within: paragraphs, list items and table rows. A line is split
 * off only where the parser certainly starts a new block; anywhere else the text stays together,
 * which can only make the estimate higher.
 */
export function pairedTexts(text: string): string[] {
  const texts: string[][] = [];
  const lines = text.split(LINE_END);
  let open = false;
  let table = false;
  /** When the line before is a numbered item: the mark after its number, and where its text can start. */
  let numbered: { mark: string; text: number } | undefined;
  lines.forEach((line, i) => {
    if (BLANK.test(line)) {
      open = table = false;
      numbered = undefined;
      return;
    }
    if (!open) table = opensTable(line, lines[i + 1]);
    else if (table) table = TABLE_ROW.test(line);
    const [, indent = "", number = ""] = NUMBERED_ITEM.exec(line) ?? [];
    const mark = number.slice(-1);
    const item =
      ITEM.test(line) ||
      (number !== "" && mark === numbered?.mark && indent.length < numbered.text);
    // The first line of a block, or one that interrupts it.
    const starts = !open || table || item;
    numbered =
      starts && number !== "" ? { mark, text: indent.length + number.length + 1 } : undefined;
    if (starts) texts.push([line]);
    else texts.at(-1)?.push(line);
    open = true;
  });
  return texts.map((of) => of.join("\n"));
}

/**
 * Whether pairing the emphasis delimiters would take more than `MAX_EMPHASIS_STEPS`. It follows the
 * parser: each closing run walks back over the runs of its text until one that pairs with it, and
 * the runs between a pair pair no more.
 */
export function pairsTooSlowly(text: string): boolean {
  let steps = 0;
  for (const paragraph of pairedTexts(text)) {
    const runs: Run[] = [];
    let place = 0;
    for (const match of paragraph.matchAll(MARKUP)) {
      const first = match[0][0] as string;
      if (first !== "*" && first !== "_" && first !== "~") {
        place += MARKUP_STEPS;
        continue;
      }
      place += 1;
      const closer = delimiterRun(paragraph, match.index, match[0], place);
      runs.push(closer);
      if (!closer.closes) continue;
      const own = runs.length - 1;
      for (let at = own - 1; at >= 0 && closer.left > 0; at -= 1) {
        const opener = runs[at] as Run;
        steps += (runs[at + 1] as Run).place - opener.place;
        if (steps > MAX_EMPHASIS_STEPS) return true;
        if (!pairs(opener, closer)) continue;
        const use =
          closer.marker === "~" ? closer.left : opener.left > 1 && closer.left > 1 ? 2 : 1;
        opener.left -= use;
        closer.left -= use;
        for (let between = at + 1; between < own; between += 1) (runs[between] as Run).left = 0;
        // What is left of the closer walks back again from where it is.
        at = own;
      }
      // With nothing to pair with, the walk goes on to the start of the paragraph.
      if (closer.left > 0) steps += (runs[0] as Run).place;
      if (steps > MAX_EMPHASIS_STEPS) return true;
    }
  }
  return false;
}

/** A word as far as an address goes: up to whitespace or `<`. */
const WORD = /[^\s<]+/g;
const ADDRESS_START = /www\.|https?:\/\//gi;
/** Punctuation left out at the end of an address, an entity reference among it. */
const TRAILING = /(?:[!"')*,.:;?\]_~]|&[A-Za-z]*;?)+/g;

/** Whether reading the addresses of a text would take more than `MAX_ADDRESS_STEPS`. */
export function readsAddressesTooSlowly(text: string): boolean {
  let steps = 0;
  for (const [word] of text.matchAll(WORD)) {
    const starts = word.match(ADDRESS_START)?.length ?? 0;
    if (starts === 0) continue;
    let read = word.length;
    for (const [run] of word.matchAll(TRAILING)) read += (run.length * run.length) / 4;
    steps += starts * read;
    if (steps > MAX_ADDRESS_STEPS) return true;
  }
  return false;
}
