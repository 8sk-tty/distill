/**
 * Two small text helpers for the insight's `format: "markdown"` (m3.md 3.13). Neither makes HTML: the
 * text that comes out is handed to the shared markdown part (`MarkdownContent`, raw HTML off) or shown
 * as React text.
 */

// A code fence opens with 3+ backticks or tildes. As in CommonMark, the info string after a backtick fence
// holds no backtick: "```npm i```" is an inline code span on one line, not the start of a fence.
const FENCE_OPEN = /^ {0,3}(?:(`{3,})(?![^\n]*`)|(~{3,}))/;
// An ATX heading: 0-3 spaces, 1-6 `#`, then a space (or the end of the line), the text, an optional closing run of `#`.
const ATX = /^( {0,3})#{1,6}(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;

/**
 * The shared markdown part has no "headings as bold" variant (`headingsAsParagraph` draws them as plain
 * paragraphs), so the insight turns each ATX heading line into a bold line before drawing: `## Next` →
 * `**Next**`, on lines of its own so it stays a separate paragraph. The summary then keeps the section's
 * heading hierarchy (a heading inside a card must not add a level) and the heading still reads as one.
 * The bold line keeps the heading's own indentation, so a heading inside a list item stays in the item.
 * Lines inside a fenced code block are left alone. Other heading forms (underlined `===`, a heading inside
 * a quote) are drawn as ordinary text by `headingsAsParagraph`, not bold.
 */
export function headingsAsBold(source: string): string {
  const out: string[] = [];
  let fence: { char: string; length: number } | undefined;
  for (const line of source.split(/\r\n|\r|\n/)) {
    if (fence) {
      out.push(line);
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1];
      if (close && close[0] === fence.char && close.length >= fence.length) fence = undefined;
      continue;
    }
    const fenceMatch = FENCE_OPEN.exec(line);
    const open = fenceMatch?.[1] ?? fenceMatch?.[2];
    if (open) {
      fence = { char: open[0]!, length: open.length };
      out.push(line);
      continue;
    }
    const heading = ATX.exec(line);
    if (!heading) {
      out.push(line);
      continue;
    }
    // Emphasis already inside the heading would break the surrounding `**`: the whole line is bold anyway.
    const text = (heading[2] ?? "").replaceAll("**", "").replaceAll("__", "").trim();
    out.push("", ...(text === "" ? [] : [`${heading[1]}**${text}**`, ""]));
  }
  return out.join("\n");
}

// A backslash escape is kept as a placeholder while the markers go, then turned back into its character at
// the end: "5\*" is a literal star, not the start of emphasis. U+E000 (private use) is taken out of the
// source first, so a placeholder never comes from the text itself.
const ESCAPE = /\\([!-/:-@[-`{-~])/g;
const ESCAPED = /(\d+);/g;

/**
 * The summary as one line of plain text: the label of the dashboard toggle button. A button may hold
 * no link, paragraph or heading, so the markdown is flattened to its words (markers, link targets and
 * code fences go; link text, image alt text and the address of an autolink stay). Between `<` and `>`
 * only what CommonMark reads as a tag or an autolink is stripped: "<5% and >3%" is a comparison and stays.
 * Single `*emphasis*` and `_emphasis_` lose their markers (a lone `*` and `snake_case` stay), and an
 * escaped marker is the character itself.
 * It is a teaser, not a parser: an odd corner may keep a stray character, and it is always shown as text.
 * The result can be empty (an image with no alt text, a lone code fence): the caller picks another label.
 */
export function markdownPlainText(source: string): string {
  return source
    .replaceAll("", "")
    .replace(ESCAPE, (_all, char: string) => `${char.charCodeAt(0)};`)
    .replace(/^ {0,3}(?:`{3,}(?![^\n]*`)|~{3,}).*$/gm, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<([A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*|[^\s<>@]+@[^\s<>]+)>/g, "$1")
    .replace(/<\/?[A-Za-z][^>\n]*>/g, " ")
    .replace(/^ {0,3}(?:#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+|\d+[.)][ \t]+)/gm, "")
    .replace(/(\*\*|__|~~|`)/g, "")
    .replace(/\*(?=\S)([^*\n]*?\S)\*/g, "$1")
    .replace(/(^|[^\w])_(?=\S)([^_\n]*?\S)_(?!\w)/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim()
    .replace(ESCAPED, (_all, code: string) => String.fromCharCode(Number(code)));
}
