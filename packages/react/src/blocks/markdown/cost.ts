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

/** A blank line ends a paragraph, and emphasis is paired within one. */
const BLANK_LINES = /(?:\r\n|\r(?!\n)|\n)(?:[ \t]*(?:\r\n|\r(?!\n)|\n))+/;
/**
 * A run of one delimiter, or a character of other markup: the parser walks over what that markup
 * makes too.
 */
const MARKUP = /\\[\s\S]|\*+|_+|~+|[\n\r`<>[\]()&!]/g;
/** What one character of other markup adds to a walk past it, in delimiter runs. */
const MARKUP_STEPS = 2;
const WHITESPACE = /\s/;
const PUNCTUATION = /[\p{P}\p{S}]/u;

/** The kind of the character next to a run, as the parser sees it. */
function kind(code: number | undefined): "space" | "punctuation" | "other" {
  if (code === undefined) return "space";
  const character = String.fromCodePoint(code);
  if (WHITESPACE.test(character)) return "space";
  return PUNCTUATION.test(character) ? "punctuation" : "other";
}

const isDelimiter = (code: number | undefined) => code === 0x2a || code === 0x5f || code === 0x7e;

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
  const low = text.charCodeAt(at - 1);
  // A character outside the BMP is two code units, and is read whole.
  const previous = text.codePointAt(low >= 0xdc00 && low <= 0xdfff ? at - 2 : at - 1);
  const next = text.codePointAt(at + run.length);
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

/**
 * Whether pairing the emphasis delimiters would take more than `MAX_EMPHASIS_STEPS`. It follows the
 * parser: each closing run walks back over the runs of its paragraph until one that pairs with it,
 * and the runs between a pair pair no more.
 */
export function pairsTooSlowly(text: string): boolean {
  let steps = 0;
  for (const paragraph of text.split(BLANK_LINES)) {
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
