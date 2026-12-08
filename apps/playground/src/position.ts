// Pure helpers that map between document paths, text offsets and 1-based line / column numbers.
import { findNodeAtLocation, type Node } from "jsonc-parser";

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
 * The text range a diagnostic path points at. A path that does not exist in the text (a missing
 * field, say) resolves to its nearest existing ancestor; the empty path resolves to the start of
 * the text (offset 0, nothing selected).
 */
export function resolveRange(root: Node | undefined, path: Path): Range {
  if (root === undefined) return { offset: 0, length: 0 };
  for (let n = path.length; n >= 1; n--) {
    const node = findNodeAtLocation(root, path.slice(0, n));
    if (node !== undefined) return { offset: node.offset, length: node.length };
  }
  return { offset: 0, length: 0 };
}
