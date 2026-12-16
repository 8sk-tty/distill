// The state of one block's edit form, as a pure reducer (m3.md 3.17). The hook feeds it from the DOM events;
// keeping the rules here means they are tested without a DOM (test/edit-ui.test.tsx).
import { fieldChanged, fieldProblem, type FieldSpec, type ListBasis } from "./limits.ts";

export interface FormState {
  open: boolean;
  /** The block the form was opened for: its values are only ever sent as an edit of this block. */
  blockId: string;
  /** The text the form opened with, to tell whether anything changed. */
  initial: readonly string[];
  /**
   * The fields, in the order of the values: a list is changed by its items (blank lines are no change), a text
   * as typed. Empty (a form opened without them) compares every value as typed.
   */
  fields: readonly FieldSpec[];
  /**
   * The document's own items of each list field, in the order of the values (undefined for a text field): what
   * `toEdit` sends for a list the person did not change. Empty (a form opened without them) reads every list
   * from its text.
   */
  own: readonly (readonly string[] | undefined)[];
  values: readonly string[];
  /** Waiting for the host to answer. */
  saving: boolean;
  /** The last save failed; the text stays. */
  failed: boolean;
  /** The "discard your changes?" question is showing. */
  confirming: boolean;
}

export const closedForm: FormState = {
  open: false,
  blockId: "",
  initial: [],
  fields: [],
  own: [],
  values: [],
  saving: false,
  failed: false,
  confirming: false,
};

export type FormAction =
  | {
      type: "open";
      blockId: string;
      values: readonly string[];
      fields: readonly FieldSpec[];
      own: readonly (readonly string[] | undefined)[];
    }
  | { type: "change"; index: number; value: string }
  | { type: "saving" }
  | { type: "saved" }
  | { type: "failed" }
  | { type: "cancel" }
  | { type: "discard" }
  | { type: "keepEditing" }
  /** Esc. An IME composition never gets here: the form's key handler leaves Esc to the input method. */
  | { type: "escape" }
  /** The form is no longer valid (another block, or its text changed under it): close it, whatever it was doing. */
  | { type: "reset" };

export const openForm = (
  blockId: string,
  values: readonly string[],
  fields: readonly FieldSpec[] = [],
  own: readonly (readonly string[] | undefined)[] = [],
): FormAction => ({ type: "open", blockId, values, fields, own });

/**
 * What a list field opened with, to count the items it will send (limits.ts `fieldItems`); undefined for a text
 * field, and for a form opened without the document items.
 */
export function basisAt(state: FormState, index: number): ListBasis | undefined {
  const own = state.own[index];
  return own === undefined ? undefined : { initial: state.initial[index] ?? "", own };
}

/** One value differs from the one the form opened with: a list by its items, anything else as typed. */
function changedAt(state: FormState, fields: readonly FieldSpec[], index: number): boolean {
  const value = state.values[index] ?? "";
  const initial = state.initial[index] ?? "";
  const spec = fields[index];
  return spec === undefined ? value !== initial : fieldChanged(spec, value, initial);
}

/** The person changed something. `fields` (the form's own by default) say which values are lists. */
export function isDirty(state: FormState, fields: readonly FieldSpec[] = state.fields): boolean {
  return state.values.some((_, i) => changedAt(state, fields, i));
}

const sameItems = (a: readonly string[] | undefined, b: readonly string[] | undefined): boolean =>
  a === undefined || b === undefined
    ? a === b
    : a.length === b.length && a.every((item, i) => item === b[i]);

/**
 * The form to use for the block as it is now: `state` while it is still the form opened for this block over
 * the same text (`current` = the text the fields of the block would open with now, `currentOwn` = the items
 * the document holds in its lists now), else the closed form. Form state lives in a frame that stays mounted
 * when the document changes, so it can outlive what it was for: another block at the same place, or text that
 * changed under the edits. The items count too: the same text can be split differently (one item with a line
 * break, or two), and the form counts and sends the items of the document. A document change that left the
 * text and the items of this block alone keeps the form, with what was typed.
 */
export function liveForm(
  state: FormState,
  blockId: string,
  current: readonly string[] | undefined,
  currentOwn?: readonly (readonly string[] | undefined)[],
): FormState {
  if (!state.open) return state;
  if (current === undefined || state.blockId !== blockId) return closedForm;
  const sameText =
    state.initial.length === current.length && state.initial.every((v, i) => v === current[i]);
  const sameOwn =
    currentOwn === undefined ||
    (state.own.length === currentOwn.length &&
      state.own.every((items, i) => sameItems(items, currentOwn[i])));
  return sameText && sameOwn ? state : closedForm;
}

/**
 * Esc does something to the form: it answers the discard question or closes a form with no changes. A form with
 * changes (it never closes on Esc) and one that is saving leave the key alone, so the host's own handler
 * (a modal around the report) still gets it.
 */
export function escapeActs(state: FormState): boolean {
  return state.open && !state.saving && (state.confirming || !isDirty(state));
}

/**
 * Save is possible: something changed, every field fits (a list by the items it will send), the discard question
 * is not showing (Ctrl+Enter or a submit from a button in it would send what the person is about to throw
 * away), and neither this save nor another operation (`blocked`: a review action waiting for the host) is running.
 */
export function canSave(state: FormState, fields: readonly FieldSpec[], blocked = false): boolean {
  if (blocked || !state.open || state.saving || state.confirming || !isDirty(state, fields))
    return false;
  return fields.every(
    (spec, i) => fieldProblem(spec, state.values[i] ?? "", basisAt(state, i)) === undefined,
  );
}

export function formReducer(state: FormState, action: FormAction): FormState {
  switch (action.type) {
    case "open":
      return {
        ...closedForm,
        open: true,
        blockId: action.blockId,
        initial: action.values,
        fields: action.fields,
        own: action.own,
        values: action.values,
      };
    case "change": {
      if (!state.open || state.saving) return state;
      const values = state.values.slice();
      values[action.index] = action.value;
      return { ...state, values, failed: false, confirming: false };
    }
    case "saving":
      return state.open ? { ...state, saving: true, failed: false, confirming: false } : state;
    case "saved":
      return closedForm;
    case "failed":
      return state.open ? { ...state, saving: false, failed: true } : state;
    case "cancel":
      if (!state.open || state.saving) return state;
      return isDirty(state) ? { ...state, confirming: true } : closedForm;
    case "discard":
      return state.open && !state.saving ? closedForm : state;
    case "keepEditing":
      return state.confirming ? { ...state, confirming: false } : state;
    case "reset":
      return closedForm;
    case "escape":
      if (!escapeActs(state)) return state;
      // The question is open: Esc answers it with "keep editing". A form with changes does not close on Esc.
      return state.confirming ? { ...state, confirming: false } : closedForm;
  }
}
