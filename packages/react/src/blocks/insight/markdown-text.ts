/**
 * The text helper of the insight's `format: "markdown"` (m3.md 3.13): the one-line label of the dashboard
 * toggle button. It makes no HTML, only a string that is shown as React text. (The summary itself is drawn
 * by the shared markdown part, `MarkdownContent` with the `headingsAsBold` variant.)
 */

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
// One level of line-start marker (quote, bullet, number), and an ATX heading with its optional closing `#` run.
const LINE_MARKER = /^ {0,3}(?:>[ \t]?|[-*+][ \t]+|\d+[.)][ \t]+)/;
const ATX = /^ {0,3}#{1,6}(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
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

/** A line without its quote, bullet and number markers (any depth) and its heading marks. */
function flattenLine(line: string): string {
  let text = line;
  for (;;) {
    const next = text.replace(LINE_MARKER, "");
    if (next === text) break;
    text = next;
  }
  return text.replace(ATX, "$1");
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
  const text = source
    .replaceAll(MARK, "")
    .replace(CODE_SPAN, (_all, _fence: string, code: string) => keep(code.replace(/\s+/g, " ")))
    .replace(ESCAPE, (_all, char: string) => keep(char))
    .replace(/^ {0,3}(?:`{3,}(?![^\n]*`)|~{3,}).*$/gm, " ");
  const flat = flattenBlocks(text.split(/\r\n|\r|\n/))
    .map(flattenLine)
    .join("\n")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<([A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*|[^\s<>@]+@[^\s<>]+)>/g, "$1")
    .replace(/<\/?[A-Za-z][^>\n]*>/g, " ");
  const line = withoutEmphasis(flat).replace(/\s+/g, " ").trim();
  return (ONLY_MARKERS.test(line) ? "" : line).replace(
    PLACEHOLDER,
    (_all, index: string) => kept[Number(index)] ?? "",
  );
}
