/**
 * The text helper of the insight's `format: "markdown"` (m3.md 3.13): the one-line label of the dashboard
 * toggle button. It makes no HTML, only a string that is shown as React text. (The summary itself is drawn
 * by the shared markdown part, `MarkdownContent` with the `headingsAsBold` variant.)
 *
 * The work is bounded (m9.md 3.5): only the first 20,000 code points are read, and no pattern or loop
 * here may be quadratic on them. So headings, links and tags are scanned by hand where the obvious
 * regular expression backtracks.
 */
import { withinLength } from "../markdown/limits.ts";

// What is taken out of the text while the markers go, and put back at the end: a code span (its markers and
// escapes mean nothing inside it) and a backslash escape ("5\*" is a literal star, not the start of an
// emphasis). Each leaves MARK, its index and `;` behind. MARK is U+E000 (private use): it is taken out of
// the source first, so a placeholder never comes from the text itself.
const MARK = "";
const PLACEHOLDER = new RegExp(`${MARK}(\\d+);`, "g");
const CODE_SPAN = /(?<!`)(`+)([^`\n]|[^`\n][^\n]*?[^`\n])\1(?!`)/g;
const ESCAPE = /\\([!-/:-@[-`{-~])/g;

// A line that holds only `-`, `|` and `:` is a table delimiter row (`|---|:-:|`), a setext `---` underline or a
// thematic break (`- - -`). `***`, `___` and `===` are the rest of the rules and underlines.
const DASH_LINE = /^[ \t]*[-|:][-|: \t]*$/;
const RULE_LINE = /^ {0,3}(?:([*_])(?:[ \t]*\1){2,}|=+)[ \t]*$/;
// One level of line-start marker (quote, bullet, number; sticky, so markers are read one after another),
// the opening of an ATX heading, and the start of a tag.
const LINE_MARKER = / {0,3}(?:>[ \t]?|[-*+][ \t]+|\d+[.)][ \t]+)/y;
const HEADING_OPEN = /^ {0,3}#{1,6}(?=[ \t]|$)/;
const TAG_OPEN = /<\/?[A-Za-z]/g;
// An opener sits at the start or after a non-word character, a closer before a non-word character or the end,
// and neither has a space inside against the marker: "2**10" and "snake_case_name" hold no pair.
const STARS = /(^|[^\w*])(\*{1,3})(?=[^*\s])([^*\n]*?[^*\s])\2(?![\w*])/g;
const TILDES = /(^|[^\w~])~~(?=[^~\s])([^~\n]*?[^~\s])~~(?![\w~])/g;
const UNDERSCORE = /(^|[^\w])_(?=[^_\s])([^_\n]*?[^_\s])_(?!\w)/g;
const DOUBLE_UNDERSCORE = /(^|[^\w])__(?=[^_\s])([^_\n]*?[^_\s])__(?!\w)/g;
// A label of nothing but markers, as in "**__**" (the pairs went first): there is no text to show.
const ONLY_MARKERS = /^[*_~\s]+$/;

function isTableDelimiter(line: string | undefined): boolean {
  return line !== undefined && DASH_LINE.test(line) && line.includes("-") && line.includes("|");
}

/** The lines without table delimiter rows, rules and setext underlines; the pipes of a table row are spaces. */
function flattenBlocks(lines: string[]): string[] {
  const out: string[] = [];
  let inTable = false;
  lines.forEach((line, index) => {
    if (line.trim() === "") inTable = false;
    else if (isTableDelimiter(line) && lines[index - 1]?.trim()) inTable = true;
    const dropped = (DASH_LINE.test(line) && line.includes("-")) || RULE_LINE.test(line);
    if (dropped) return;
    // The header row comes before its delimiter row, so the row above the delimiter is a table row too.
    out.push(inTable || isTableDelimiter(lines[index + 1]) ? line.replaceAll("|", " ") : line);
  });
  return out;
}

/** The text of an ATX heading line, without its opening and optional closing `#` run; else the line. */
function headingText(line: string): string {
  const open = HEADING_OPEN.exec(line);
  if (!open) return line;
  const blank = (index: number): boolean => line[index] === " " || line[index] === "\t";
  let start = open[0].length;
  while (blank(start)) start += 1;
  let end = line.length;
  while (end > start && blank(end - 1)) end -= 1;
  let hashes = end;
  while (hashes > start && line[hashes - 1] === "#") hashes -= 1;
  // A closing run has a space before it: "# a#" keeps its `#`, and so does a heading that is only `#`.
  if (hashes < end && hashes > start && blank(hashes - 1)) {
    end = hashes;
    while (end > start && blank(end - 1)) end -= 1;
  }
  return line.slice(start, end);
}

/** A line without its quote, bullet and number markers (any depth) and its heading marks. */
function flattenLine(line: string): string {
  let start = 0;
  LINE_MARKER.lastIndex = 0;
  while (LINE_MARKER.test(line)) start = LINE_MARKER.lastIndex;
  return headingText(line.slice(start));
}

/**
 * `[label](target)` (or `![alt](target)`) replaced by its label, as
 * `/\[([^\]]*)\]\([^)]*\)/g` would, in one pass.
 */
function withoutTargets(text: string, open: "[" | "!["): string {
  let out = "";
  let done = 0;
  let from = 0;
  for (;;) {
    const start = text.indexOf(open, from);
    if (start < 0) break;
    const close = text.indexOf("]", start + open.length);
    if (close < 0) break;
    // Every opener before `close` ends its label there too, so none of them can do better.
    from = close + 1;
    if (text[from] !== "(") continue;
    const end = text.indexOf(")", from + 1);
    if (end < 0) break;
    out += text.slice(done, start) + text.slice(start + open.length, close);
    done = from = end + 1;
  }
  return out + text.slice(done);
}

/** Tags replaced by a space, as `/<\/?[A-Za-z][^>\n]*>/g` would, in one pass. */
function withoutTags(text: string): string {
  let out = "";
  let done = 0;
  TAG_OPEN.lastIndex = 0;
  for (let match = TAG_OPEN.exec(text); match; match = TAG_OPEN.exec(text)) {
    let end = TAG_OPEN.lastIndex;
    while (end < text.length && text[end] !== ">" && text[end] !== "\n") end += 1;
    // With no `>` on the line, no later `<` of it has one either: go on after it.
    TAG_OPEN.lastIndex = end;
    if (text[end] !== ">") continue;
    out += `${text.slice(done, match.index)} `;
    done = TAG_OPEN.lastIndex = end + 1;
  }
  return out + text.slice(done);
}

/** Strip emphasis markers that come in a pair, innermost first (a nested `**a *b* c**` needs two rounds). */
function withoutEmphasis(text: string): string {
  let current = text;
  for (let round = 0; round < 3; round += 1) {
    const next = current
      .replace(STARS, "$1$3")
      .replace(TILDES, "$1$2")
      .replace(UNDERSCORE, "$1$2")
      // `__init__` is a name as often as it is bold: only a pair around several words is emphasis.
      .replace(DOUBLE_UNDERSCORE, (all, before: string, inner: string) =>
        /\s/.test(inner) ? `${before}${inner}` : all,
      );
    if (next === current) break;
    current = next;
  }
  return current;
}

/**
 * The summary as one line of plain text: the label of the dashboard toggle button. A button may hold
 * no link, paragraph or heading, so the markdown is flattened to its words: link targets, code fences, the
 * delimiter row and pipes of a table, rules, setext underlines, and the marks of a heading, quote or list
 * go; link text, image alt text, the text of a code span and the address of an autolink stay. Between `<`
 * and `>` only what CommonMark reads as a tag or an autolink is stripped: "<5% and >3%" is a comparison and
 * stays.
 * Only real pairs lose their markers (`**x**`, `*x*`, `_x_`, `~~x~~`, and `__x y__` around several words):
 * a lone `*`, "2**10", `snake_case` and `__init__` stay, and so does everything inside a code span. An
 * escaped marker is the character itself.
 * It is a teaser, not a parser: an odd corner may keep a stray character, and it is always shown as text.
 * The result can be empty (an image with no alt text, a lone code fence): the caller picks another label.
 */
export function markdownPlainText(source: string): string {
  const kept: string[] = [];
  const keep = (text: string): string => `${MARK}${kept.push(text) - 1};`;
  const text = withinLength(source)
    .replaceAll(MARK, "")
    .replace(CODE_SPAN, (_all, _fence: string, code: string) => keep(code.replace(/\s+/g, " ")))
    .replace(ESCAPE, (_all, char: string) => keep(char))
    // A code fence. `(?!`)` takes the whole run: a shorter one would rescan the line for every length.
    .replace(/^ {0,3}(?:`{3,}(?!`)(?![^\n]*`)|~{3,}).*$/gm, " ");
  const lines = flattenBlocks(text.split(/\r\n|\r|\n/))
    .map(flattenLine)
    .join("\n");
  const flat = withoutTags(
    withoutTargets(withoutTargets(lines, "!["), "[").replace(
      /<([A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*|[^\s<>@]+@[^\s<>]+)>/g,
      "$1",
    ),
  );
  const line = withoutEmphasis(flat).replace(/\s+/g, " ").trim();
  return (ONLY_MARKERS.test(line) ? "" : line).replace(
    PLACEHOLDER,
    (_all, index: string) => kept[Number(index)] ?? "",
  );
}
