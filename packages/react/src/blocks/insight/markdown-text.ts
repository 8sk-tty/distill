/**
 * Two small text helpers for the insight's `format: "markdown"` (m3.md 3.13). Neither makes HTML: the
 * text that comes out is handed to the shared markdown part (`MarkdownContent`, raw HTML off) or shown
 * as React text.
 */

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/;
// An ATX heading: 1-6 `#`, then a space (or the end of the line), the text, an optional closing run of `#`.
const ATX = /^ {0,3}#{1,6}(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;

/**
 * The shared markdown part has no "headings as bold" variant (`headingsAsParagraph` draws them as plain
 * paragraphs), so the insight turns each ATX heading line into a bold line before drawing: `## Next` →
 * `**Next**`, on lines of its own so it stays a separate paragraph. The summary then keeps the section's
 * heading hierarchy (a heading inside a card must not add a level) and the heading still reads as one.
 * Lines inside a fenced code block are left alone. Other heading forms (underlined `===`, a heading inside
 * a quote or a list item) are drawn as ordinary text by `headingsAsParagraph`, not bold.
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
    const open = FENCE_OPEN.exec(line)?.[1];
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
    const text = (heading[1] ?? "").replaceAll("**", "").replaceAll("__", "").trim();
    out.push("", ...(text === "" ? [] : [`**${text}**`, ""]));
  }
  return out.join("\n");
}

/**
 * The summary as one line of plain text: the label of the dashboard toggle button. A button may hold
 * no link, paragraph or heading, so the markdown is flattened to its words (markers, link targets and
 * code fences go; link text and image alt text stay). It is a teaser, not a parser: an odd corner may
 * keep a stray character, and it is always shown as text.
 */
export function markdownPlainText(source: string): string {
  return source
    .replace(/^ {0,3}(`{3,}|~{3,}).*$/gm, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>\n]*>/g, " ")
    .replace(/^ {0,3}(?:#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+|\d+[.)][ \t]+)/gm, "")
    .replace(/(\*\*|__|~~|`|\*)/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
