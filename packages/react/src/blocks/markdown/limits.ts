/**
 * The limits of the markdown text the library parses (m9.md 3.5). Over them, the text is shown in
 * full but undecorated. This bounds the work, not the time: a hostile source just under the length
 * limit is still parsed, and some shapes (nested list markers above all) take seconds.
 */

/** The longest source that is parsed, in code points. */
export const MARKDOWN_MAX_CODE_POINTS = 20_000;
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
