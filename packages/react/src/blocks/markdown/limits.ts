/**
 * The limits of the markdown text the library parses (m9.md 3.5). Over them, the text is shown in
 * full but undecorated. They bound the work, not the time: a hostile source within them is still
 * parsed, and some shapes (`*a_ ` repeated to the length limit) take seconds.
 */

/** The longest source that is parsed, in code points. */
export const MARKDOWN_MAX_CODE_POINTS = 20_000;
/** The most container markers in a row that a line may open with and still be parsed. */
const MAX_LINE_MARKERS = 100;
/** The deepest node of a parsed tree that is still drawn, in levels below the root. */
export const MARKDOWN_MAX_DEPTH = 100;

/** `text` up to its first `MARKDOWN_MAX_CODE_POINTS` code points. Reads no further than that. */
export function withinLength(text: string): string {
  if (text.length <= MARKDOWN_MAX_CODE_POINTS) return text;
  let end = 0;
  for (let count = 0; count < MARKDOWN_MAX_CODE_POINTS && end < text.length; count += 1)
    end += (text.codePointAt(end) as number) > 0xffff ? 2 : 1;
  return text.slice(0, end);
}

/**
 * A remark plugin that throws on a tree deeper than `MARKDOWN_MAX_DEPTH`. It walks without
 * recursion, and counts the parsed tree (the characters of the source say nothing about nesting).
 */
export function remarkDepthLimit() {
  return (tree: unknown): void => {
    const stack: [node: unknown, depth: number][] = [[tree, 0]];
    for (let entry = stack.pop(); entry; entry = stack.pop()) {
      const [node, depth] = entry;
      if (depth > MARKDOWN_MAX_DEPTH) throw new RangeError("markdown: nested too deeply");
      for (const child of (node as { children?: readonly unknown[] }).children ?? [])
        stack.push([child, depth + 1]);
    }
  };
}

const LINE_END = /\r\n?|\n/;
/**
 * A block quote marker, a list marker or the label of a footnote definition (the containers of GFM),
 * matched where the one before it ended (`y`): linear in the line.
 */
const MARKER = /[ \t]*(?:>|(?:[-+*]|\d{1,9}[.)])(?=[ \t])|\[\^(?:\\.|[^\\\]\s]){1,999}\]:)/y;
/** Only `-`, or only `*`, with spaces and tabs: a thematic break, which the parser reads at once. */
const THEMATIC_BREAK = /^[ \t]*(?:-[- \t]*|\*[* \t]*)$/;

function opensTooManyContainers(line: string): boolean {
  MARKER.lastIndex = 0;
  for (let count = 0; count <= MAX_LINE_MARKERS; count += 1) if (!MARKER.test(line)) return false;
  return !THEMATIC_BREAK.test(line);
}

/**
 * Whether a source is not to be parsed, asked before any parse: it is over the length limit, or one
 * of its lines opens with more than `MAX_LINE_MARKERS` markers (the parser is quadratic in the
 * markers of one line, and the depth limit sees the tree only after that). The lines are read as
 * they stand, so such a line inside a code block counts too: an accepted false positive.
 */
export function tooHeavyToParse(text: string): boolean {
  if (withinLength(text).length < text.length) return true;
  // The parser drops a byte order mark, so the first line starts after it.
  return text
    .slice(text.startsWith("\uFEFF") ? 1 : 0)
    .split(LINE_END)
    .some(opensTooManyContainers);
}
