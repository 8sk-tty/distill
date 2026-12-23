// Writes an imported dataset into the editor's JSON text. Only `datasets[name]` is inserted or replaced: the rest of the
// text stays as it is, byte for byte (a parse-and-stringify round trip would round large integers, drop duplicate keys
// and reformat). The text is spliced here from jsonc-parser's tree: its `modify` reformats neighbouring lines, edits
// the first of duplicate keys (JSON.parse reads the last) and is slow on a large value.
import type { InlineDataset } from "@8sk-tty/distill-schema";
import { parseTree, type Node } from "jsonc-parser";

/**
 * Longest dataset JSON, in characters, that is written into the editor. In Chromium an import of 10 million characters
 * takes a few seconds to paint and one of 19 million about 7.
 */
export const MAX_DATASET_TEXT = 10_000_000;

export type AddResult =
  | { ok: true; text: string }
  /** `document`: the text is not a JSON object whose `datasets` (if any) is an object */
  | { ok: false; reason: "document" | "too_large" };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The datasets of the document, or undefined when the text cannot take a dataset. */
function readDatasets(text: string): Record<string, unknown> | undefined {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isObject(doc)) return undefined;
  const datasets = Object.hasOwn(doc, "datasets") ? doc.datasets : {};
  return isObject(datasets) ? datasets : undefined;
}

export function hasDataset(text: string, name: string): boolean {
  const datasets = readDatasets(text);
  return datasets !== undefined && Object.hasOwn(datasets, name);
}

/** The last property of that key, which is the one JSON.parse keeps. */
const property = (object: Node, key: string) =>
  object.children
    ?.slice()
    .reverse()
    .find((child) => child.children?.[0]?.value === key);

/** Keys alone are a lower bound of the text, so a far too long dataset is refused without writing it out. */
function keysAloneExceed({ columns, rows }: InlineDataset): boolean {
  const perRow = columns.reduce((sum, { key }) => sum + JSON.stringify(key).length, 0);
  return perRow * rows.length > MAX_DATASET_TEXT;
}

/** Inserts or replaces `datasets[name]`, following the document's indentation and line breaks. */
export function addDataset(text: string, name: string, dataset: InlineDataset): AddResult {
  const root = readDatasets(text) && parseTree(text);
  if (!root) return { ok: false, reason: "document" };
  if (keysAloneExceed(dataset)) return { ok: false, reason: "too_large" };

  /** What precedes `node` on its line when that is only indentation, otherwise "". */
  const leading = (node: Node) => {
    const before = text.slice(text.lastIndexOf("\n", node.offset - 1) + 1, node.offset);
    return before.trim() === "" ? before : "";
  };
  // The root's first property is the one line known to be nested once. JSON.stringify takes at most 10 characters.
  const first = root.children?.[0];
  const unit = (first && leading(first).slice(0, 10)) || "  ";
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  /** Indentation of the line that starts with `node`; for one inside a line, that of its nesting `depth`. */
  const indentOf = (node: Node, depth: number) => leading(node) || unit.repeat(depth);
  const splice = (from: number, to: number, content: string): AddResult => ({
    ok: true,
    text: text.slice(0, from) + content + text.slice(to),
  });

  const datasets = property(root, "datasets");
  const object = datasets?.children?.[1] ?? root;
  const depth = datasets ? 2 : 1;
  const existing = datasets && property(object, name);
  const last = object.children?.at(-1);

  // The indentation of the line that gets the new or replaced property.
  const sibling = existing ?? last;
  const emptyIndent = datasets ? indentOf(datasets, 1) + unit : unit;
  const indent = sibling ? indentOf(sibling, depth) : emptyIndent;
  const valueIndent = datasets ? indent : indent + unit;
  const value = JSON.stringify(dataset, null, unit).replaceAll("\n", eol + valueIndent);
  if (value.length > MAX_DATASET_TEXT) return { ok: false, reason: "too_large" };

  const old = existing?.children?.[1];
  if (old) return splice(old.offset, old.offset + old.length, value);

  const named = `${JSON.stringify(name)}: ${value}`;
  const added = datasets ? named : `"datasets": {${eol}${valueIndent}${named}${eol}${indent}}`;
  if (last) {
    const end = last.offset + last.length;
    return splice(end, end, `,${eol}${indent}${added}`);
  }
  const closeIndent = datasets ? indentOf(datasets, 1) : "";
  return splice(
    object.offset + 1,
    object.offset + object.length - 1,
    `${eol}${indent}${added}${eol}${closeIndent}`,
  );
}
