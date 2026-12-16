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
 * Characters left in the field; negative when over. For a list field it is the room left in its LONGEST item
 * (the limit is per item).
 */
export function remainingChars(spec: FieldSpec, value: string): number {
  if (spec.list === undefined) return spec.limit - codePointLength(value);
  return (
    spec.limit - listItems(value).reduce((max, item) => Math.max(max, codePointLength(item)), 0)
  );
}

/**
 * Why a value cannot be saved, if it cannot: "empty" (a text field with nothing but spaces: the schema needs a
 * character, and a blank text would draw nothing), "over" (more characters than the limit; in a list, in one
 * item) or "tooMany" (a list with more items than allowed). A list may be empty.
 *
 * The limits are for what the person writes. Given the text the form opened with (`initial`), a field the person
 * did not change has no problem: an AI list longer than the limits does not block a save of the summary alone.
 */
export function fieldProblem(
  spec: FieldSpec,
  value: string,
  initial?: string,
): "empty" | "over" | "tooMany" | undefined {
  if (initial !== undefined && !fieldChanged(spec, value, initial)) return undefined;
  if (spec.list === undefined) {
    if (value.trim() === "") return "empty";
    return codePointLength(value) > spec.limit ? "over" : undefined;
  }
  if (listItems(value).length > spec.list.maxItems) return "tooMany";
  return remainingChars(spec, value) < 0 ? "over" : undefined;
}
