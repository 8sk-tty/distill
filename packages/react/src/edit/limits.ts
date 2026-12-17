// Limits of the edit fields (m3.md 3.17). `applyBlockEdit` (schema package) enforces the same numbers but does
// not export them (schema/src/edit.ts is sensitive and frozen for this task), so they are repeated here and
// pinned by test/edit-ui.test.tsx (which also runs applyBlockEdit against them). If the UI said "fits" and
// applyBlockEdit said `edit_invalid`, the save button would be enabled for a text that can never be saved.

/** The most characters a callout body may have after an edit. */
export const CALLOUT_BODY_MAX = 10_000;
/** The most characters an insight summary may have after an edit (an edit-only limit; the schema has none). */
export const SUMMARY_MAX = 20_000;
/** The most items an insight list (highlights, concerns) may have after an edit. */
export const LIST_ITEMS_MAX = 20;
/** The most characters one item of an insight list may have. */
export const LIST_ITEM_MAX = 2_000;

/**
 * The most characters (in all: the summary and every item) `applyBlockEdit` keeps as an insight's `original`;
 * a larger one is not kept (`original_not_kept`), so Restore does not apply.
 */
export const ORIGINAL_MAX = 20_000;

/**
 * What a field needs: which label it has (a message key) and its limit in characters. A `list` field is one
 * item per line: `limit` is then the characters of one ITEM, and `list.maxItems` the number of items.
 */
export interface FieldSpec {
  label: "bodyLabel" | "summaryLabel" | "highlightsLabel" | "concernsLabel";
  limit: number;
  list?: { maxItems: number };
}

/** Characters as code points, which is how the schema counts them (an emoji is one, not two). */
export function codePointLength(s: string): number {
  // A UTF-16 length is at least the code point count, so a short string needs no spreading.
  return s.length <= 1 ? s.length : [...s].length;
}

/**
 * The items of a list field: one per line, blank lines left out (as `applyBlockEdit` does). A line is kept as
 * typed, spaces included: the schema does not trim it either.
 */
export function listItems(value: string): string[] {
  return value.split(/\r?\n/).filter((line) => line.trim() !== "");
}

/**
 * The person changed the field: a text differs as typed; a list differs by its ITEMS, so blank lines and a
 * trailing newline alone are no change. `initial` is the text the form opened with.
 */
export function fieldChanged(spec: FieldSpec, value: string, initial: string): boolean {
  if (spec.list === undefined) return value !== initial;
  const next = listItems(value);
  const before = listItems(initial);
  return next.length !== before.length || next.some((item, i) => item !== before[i]);
}

/**
 * What a list field had when the form opened: its text, and the items the document holds, which can differ from
 * the text's lines (an item may hold a line break, or be blank). The items are read only for a list the person
 * did not change (`fieldItems`).
 */
export interface ListBasis {
  /** The text the form opened with. */
  initial: string;
  /** The document's own items, as `toEdit` sends them for a list that was not changed. */
  own: readonly string[];
}

/**
 * The items a list field will send, counted as the host counts them (blank ones left out). A list the person
 * did not change goes back as the document has it, so its items are `basis.own`; a changed one is split again
 * from its text, one item per line. Without a `basis` every list is read from its text.
 */
export function fieldItems(spec: FieldSpec, value: string, basis?: ListBasis): string[] {
  if (basis !== undefined && !fieldChanged(spec, value, basis.initial))
    return basis.own.filter((item) => item.trim() !== "");
  return listItems(value);
}

/**
 * Characters left in the field; negative when over. For a list field it is the room left in its LONGEST item
 * (the limit is per item), among the items it will send (`fieldItems`).
 */
export function remainingChars(spec: FieldSpec, value: string, basis?: ListBasis): number {
  if (spec.list === undefined) return spec.limit - codePointLength(value);
  return (
    spec.limit -
    fieldItems(spec, value, basis).reduce((max, item) => Math.max(max, codePointLength(item)), 0)
  );
}

/**
 * Why a value cannot be saved, if it cannot: "empty" (a text field with nothing but spaces: the schema needs a
 * character, and a blank text would draw nothing), "over" (more characters than the limit; in a list, in one
 * item) or "tooMany" (a list with more items than allowed). A list may be empty.
 *
 * It does not matter whether the person changed the field: `applyBlockEdit` validates the WHOLE edit on every
 * save (m3.md 3.17), so a summary, a list or an item over a limit blocks the save even when it was already
 * over in the document (an AI text longer than the edit limits has to be shortened before any save). A list
 * is counted by the items it will send (`fieldItems`), so Save agrees with what the host accepts.
 */
export function fieldProblem(
  spec: FieldSpec,
  value: string,
  basis?: ListBasis,
): "empty" | "over" | "tooMany" | undefined {
  if (spec.list === undefined) {
    if (value.trim() === "") return "empty";
    return codePointLength(value) > spec.limit ? "over" : undefined;
  }
  if (fieldItems(spec, value, basis).length > spec.list.maxItems) return "tooMany";
  return remainingChars(spec, value, basis) < 0 ? "over" : undefined;
}

/**
 * Editing this list rewrites its items: the form shows one item per line and splits the text again on save, so an
 * item that holds a line break becomes several, and an empty or space-only one is dropped. True when the
 * document's own items (`own`, as the form opened) hold either; the form says so under the list.
 */
export function splitsOnEdit(own: readonly string[] | undefined): boolean {
  return own !== undefined && own.some((item) => item.trim() === "" || item.includes("\n"));
}
