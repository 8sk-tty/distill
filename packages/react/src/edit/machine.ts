// The state of one block's edit form, as a pure reducer (m3.md 3.17). The hook feeds it from the DOM events;
// keeping the rules here means they are tested without a DOM (test/edit-ui.test.tsx).
import { fieldProblem, type FieldSpec } from "./limits.ts";

export interface FormState {
  open: boolean;
  /** The text the form opened with, to tell whether anything changed. */
  initial: readonly string[];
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
  initial: [],
  values: [],
  saving: false,
  failed: false,
  confirming: false,
};

export type FormAction =
  | { type: "open"; values: readonly string[] }
  | { type: "change"; index: number; value: string }
  | { type: "saving" }
  | { type: "saved" }
  | { type: "failed" }
  | { type: "cancel" }
  | { type: "discard" }
  | { type: "keepEditing" }
  /** Esc. `composing`: an IME composition is in progress (Esc then ends the composition, not the form). */
  | { type: "escape"; composing: boolean };

export const openForm = (values: readonly string[]): FormAction => ({ type: "open", values });

export function isDirty(state: FormState): boolean {
  return state.values.some((v, i) => v !== state.initial[i]);
}

/** Save is possible: something changed, every field fits, and no save is running. */
export function canSave(state: FormState, fields: readonly FieldSpec[]): boolean {
  if (!state.open || state.saving || !isDirty(state)) return false;
  return fields.every((spec, i) => fieldProblem(spec, state.values[i] ?? "") === undefined);
}

export function formReducer(state: FormState, action: FormAction): FormState {
  switch (action.type) {
    case "open":
      return { ...closedForm, open: true, initial: action.values, values: action.values };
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
    case "escape":
      if (!state.open || state.saving || action.composing) return state;
      // The question is open: Esc answers it with "keep editing". A form with changes does not close on Esc.
      if (state.confirming) return { ...state, confirming: false };
      return isDirty(state) ? state : closedForm;
  }
}
