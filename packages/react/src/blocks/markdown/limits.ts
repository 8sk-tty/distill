/**
 * The limits of the markdown text the library parses (m9.md 3.5). Over them, the text is shown in
 * full but undecorated. They bound the work of the shapes known to be slow (markers in one line,
 * emphasis delimiters, addresses written without link syntax), not the time of every source.
 */
import { pairsTooSlowly, readsAddressesTooSlowly } from "./cost.ts";

/** The longest source that is parsed, in code points. */
export const MARKDOWN_MAX_CODE_POINTS = 20_000;
/** The most container markers in a row that a line may open with and still be parsed. */
const MAX_LINE_MARKERS = 100;
/** The deepest node of a parsed tree that is still drawn, in levels below the root. */
export const MARKDOWN_MAX_DEPTH = 100;
/**
 * The most table cells drawn, over all tables of a text and with the header. A cell that is written
 * takes two characters, so only tables with missing cells come near it.
 */
const MAX_TABLE_CELLS = 10_000;
/** The most characters of addresses drawn for references: the longest definition times their number. */
const MAX_REFERENCED_CHARACTERS = 1_000_000;

/** `text` up to its first `MARKDOWN_MAX_CODE_POINTS` code points. Reads no further than that. */
export function withinLength(text: string): string {
  if (text.length <= MARKDOWN_MAX_CODE_POINTS) return text;
  let end = 0;
  for (let count = 0; count < MARKDOWN_MAX_CODE_POINTS && end < text.length; count += 1)
    end += (text.codePointAt(end) as number) > 0xffff ? 2 : 1;
  return text.slice(0, end);
}

interface TreeNode {
  type?: string;
  children?: readonly TreeNode[];
  /** The columns of a table. */
  align?: readonly unknown[] | null;
  /** The address and title of a definition. */
  url?: string;
  title?: string | null;
}

/**
 * A remark plugin that throws on a tree deeper than `MARKDOWN_MAX_DEPTH`, or one that draws far more
 * than its source holds: a table gives each row a cell per column, however few it wrote, and each
 * reference repeats the address of its definition. It walks without recursion, and counts the
 * parsed tree (the characters of the source say nothing about nesting).
 */
export function remarkTreeLimits() {
  return (tree: unknown): void => {
    let cells = 0;
    let references = 0;
    let longest = 0;
    const stack: [node: TreeNode, depth: number][] = [[tree as TreeNode, 0]];
    for (let entry = stack.pop(); entry; entry = stack.pop()) {
      const [node, depth] = entry;
      if (depth > MARKDOWN_MAX_DEPTH) throw new RangeError("markdown: nested too deeply");
      const children = node.children ?? [];
      if (node.type === "table") cells += (node.align?.length ?? 0) * children.length;
      else if (node.type === "linkReference" || node.type === "imageReference") references += 1;
      else if (node.type === "definition")
        longest = Math.max(longest, (node.url?.length ?? 0) + (node.title?.length ?? 0));
      for (const child of children) stack.push([child, depth + 1]);
    }
    if (cells > MAX_TABLE_CELLS) throw new RangeError("markdown: too many table cells");
    if (references * longest > MAX_REFERENCED_CHARACTERS)
      throw new RangeError("markdown: too much text behind its references");
  };
}

const LINE_END = /\r\n?|\n/;
/**
 * A block quote marker, a list marker or the label of a footnote definition (the containers of GFM),
 * matched where the one before it ended (`y`): linear in the line. As in the parser, a label cannot
 * hold a space or a tab, but may hold other Unicode whitespace.
 */
const MARKER = /[ \t]*(?:>|(?:[-+*]|\d{1,9}[.)])(?=[ \t])|\[\^(?:\\[^ \t]|[^\\\] \t]){1,999}\]:)/y;
/** Only `-`, or only `*`, with spaces and tabs: a thematic break, which the parser reads at once. */
const THEMATIC_BREAK = /^[ \t]*(?:-[- \t]*|\*[* \t]*)$/;

function opensTooManyContainers(line: string): boolean {
  MARKER.lastIndex = 0;
  for (let count = 0; count <= MAX_LINE_MARKERS; count += 1) if (!MARKER.test(line)) return false;
  return !THEMATIC_BREAK.test(line);
}

/**
 * Whether a source is not to be parsed, asked before any parse: it is over the length limit, one of
 * its lines opens with more than `MAX_LINE_MARKERS` markers (the parser is quadratic in the markers
 * of one line, and the depth limit sees the tree only after that), or its emphasis delimiters or
 * addresses would take too long to read (`cost.ts`). The source is read as it stands, so what is
 * inside a code block counts too: an accepted false positive.
 */
export function tooHeavyToParse(text: string): boolean {
  if (withinLength(text).length < text.length) return true;
  // The parser drops a byte order mark, so the first line starts after it.
  const source = text.slice(text.startsWith("\uFEFF") ? 1 : 0);
  return (
    source.split(LINE_END).some(opensTooManyContainers) ||
    pairsTooSlowly(source) ||
    readsAddressesTooSlowly(source)
  );
}
