// Writes an imported dataset into the editor's JSON text. Keys are only ever defined as own properties
// (spread, computed keys), so "__proto__" and "constructor" are ordinary dataset names.
import type { InlineDataset } from "@8sk-tty/distill-schema";

type Obj = Record<string, unknown>;

const isObject = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The document and its datasets, or undefined when the text cannot take a dataset. */
function read(text: string): { doc: Obj; datasets: Obj } | undefined {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isObject(doc)) return undefined;
  const datasets = Object.hasOwn(doc, "datasets") ? doc.datasets : {};
  return isObject(datasets) ? { doc, datasets } : undefined;
}

export function hasDataset(text: string, name: string): boolean {
  const found = read(text);
  return found !== undefined && Object.hasOwn(found.datasets, name);
}

/** The new text, or undefined when `text` is not a JSON object whose `datasets` (if any) is an object. */
export function addDataset(text: string, name: string, dataset: InlineDataset): string | undefined {
  const found = read(text);
  if (!found) return undefined;
  const datasets = { ...found.datasets, [name]: dataset };
  return JSON.stringify({ ...found.doc, datasets }, null, 2);
}
