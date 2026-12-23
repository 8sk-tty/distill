// A reader's move, a switch, a filter change (bar or chart click), presenting or closing the notes would take
// an edit form away and lose what was typed in it (M4 assumption A-15). The form says nothing about its draft in the DOM, so the text each field
// had when the focus first came to its form is what it is compared with.
import { useCallback, useEffect } from "react";

const FORM = "form[data-distill-edit-form]";

// By field, not by deck: the swipe on the slide asks from outside the component that records them.
const opened = new WeakMap<HTMLTextAreaElement, string>();

/** The first changed field of the deck's forms, if there is one. */
export function draftField(deck: Element | null | undefined): HTMLTextAreaElement | undefined {
  const fields = deck?.querySelectorAll<HTMLTextAreaElement>(`${FORM} textarea`) ?? [];
  for (const field of fields) {
    const before = opened.get(field);
    if (before === undefined || field.value === before) continue;
    return field;
  }
  return undefined;
}

/** Focuses the draft; false when there is none. */
export function holdDraft(deck: Element | null | undefined): boolean {
  // Never hidden behind a preview tab: slides on screen always lay the form out wide.
  const field = draftField(deck);
  field?.focus();
  return field !== undefined;
}

/** Records the text of the deck's forms, and returns `holdDraft` for this deck. */
export function useDraftGuard(deck: () => Element | null | undefined): () => boolean {
  useEffect(() => {
    const root = deck();
    if (!root) return;
    const onFocus = (event: Event) => {
      const form = (event.target as Element).closest(FORM);
      for (const field of form?.querySelectorAll("textarea") ?? []) {
        if (!opened.has(field)) opened.set(field, field.value);
      }
    };
    root.addEventListener("focusin", onFocus);
    return () => root.removeEventListener("focusin", onFocus);
  }, [deck]);
  return useCallback(() => holdDraft(deck()), [deck]);
}
