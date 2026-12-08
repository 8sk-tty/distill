// Pure helpers that map between document paths, text offsets and 1-based line / column numbers.
import type { Node } from "jsonc-parser";

export type Path = (string | number)[];

export interface Range {
  offset: number;
  length: number;
}

export interface Position {
  /** 1-based */
  line: number;
  /** 1-based, in UTF-16 code units (what `textarea.selectionStart` counts) */
  column: number;
}

/** Line and column of `offset` in `text`. Offsets past the end clamp to the end of the text. */
export function lineColumn(text: string, offset: number): Position {
  const end = Math.max(0, Math.min(offset, text.length));
  let line = 1;
  let lineStart = 0;
  for (let i = text.indexOf("\n"); i !== -1 && i < end; i = text.indexOf("\n", i + 1)) {
    line += 1;
    lineStart = i + 1;
  }
  return { line, column: end - lineStart + 1 };
}

/** Same notation as the schema package's messages: `root.children[2].props`. `[]` is the document itself. */
export function pathToText(path: Path): string {
  let s = "";
  for (const p of path) s += typeof p === "number" ? `[${p}]` : s === "" ? p : `.${p}`;
  return s;
}

/**
 * Child of `node` for one path segment. Objects use the LAST property with that key, because
 * `JSON.parse` keeps the last duplicate (`findNodeAtLocation` would return the first).
 */
function childAt(node: Node, segment: string | number): Node | undefined {
  if (node.type === "object" && typeof segment === "string") {
    let found: Node | undefined;
    for (const property of node.children ?? []) {
      const [key, value] = property.children ?? [];
      if (key?.value === segment && value !== undefined) found = value;
    }
    return found;
  }
  if (node.type === "array" && typeof segment === "number") return node.children?.[segment];
  return undefined;
}

/**
 * The text range a diagnostic path points at. A path that does not exist in the text (a missing
 * field, say) resolves to its nearest existing ancestor; the empty path resolves to the start of
 * the text (offset 0, nothing selected).
 */
export function resolveRange(root: Node | undefined, path: Path): Range {
  let found: Node | undefined;
  let node = root;
  for (const segment of path) {
    node = node && childAt(node, segment);
    if (node === undefined) break;
    found = node;
  }
  return found ? { offset: found.offset, length: found.length } : { offset: 0, length: 0 };
}
