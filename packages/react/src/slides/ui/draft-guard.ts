// A reader's move, a switch, a filter change (bar or chart click), presenting or closing the notes would take
// an edit form away and lose what was typed in it (M4 assumption A-15). The form says nothing about its draft in the DOM, so the text each field
// had when the focus first came to its form is what it is compared with.
import { useCallback, useEffect } from "react";

const FORM = "form[data-distill-edit-form]";

// A key press that hands the focus to a draft does nothing more until it is released: its repeats would
// type into the field. They are swallowed on the way down, ahead of every handler. `event.code`s:
/** The key that is held down. */
let down: string | undefined;
/** The held key that gave a draft the focus. */
let stopped: string | undefined;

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

/** Gives a draft's field the focus. Every such move of the focus goes through here. */
export function focusDraft(field: HTMLElement): void {
  if (!field.matches(":focus")) stopped = down;
  field.focus();
}

/** Focuses the draft; false when there is none. */
export function holdDraft(deck: Element | null | undefined): boolean {
  // Never hidden behind a preview tab: slides on screen always lay the form out wide.
  const field = draftField(deck);
  if (field) focusDraft(field);
  return field !== undefined;
}

function onKeyDown(event: KeyboardEvent): void {
  down = event.code;
  if (event.code !== stopped) return;
  // A fresh press of it ends it too, so that a lost keyup leaves no key dead. Another key does not:
  // this one is still down.
  if (!event.repeat) stopped = undefined;
  else {
    event.preventDefault();
    event.stopPropagation();
  }
}

/** Space clicks a button on this event: by then its key is released, and stops nothing. */
function onKeyUp(event: KeyboardEvent): void {
  if (event.code === down) down = undefined;
  if (event.code === stopped) stopped = undefined;
}

/** Records the text of the deck's forms, and returns `holdDraft` for this deck. */
export function useDraftGuard(deck: () => Element | null | undefined): () => boolean {
  useEffect(() => {
    // Each deck listens for itself, so that one that unmounts takes only its own listeners along.
    // Hearing a key twice changes nothing.
    const keydown = (event: KeyboardEvent) => onKeyDown(event);
    const keyup = (event: KeyboardEvent) => onKeyUp(event);
    document.addEventListener("keydown", keydown, true);
    document.addEventListener("keyup", keyup, true);
    const root = deck();
    const onFocus = (event: Event) => {
      const form = (event.target as Element).closest(FORM);
      for (const field of form?.querySelectorAll("textarea") ?? []) {
        if (!opened.has(field)) opened.set(field, field.value);
      }
    };
    root?.addEventListener("focusin", onFocus);
    return () => {
      document.removeEventListener("keydown", keydown, true);
      document.removeEventListener("keyup", keyup, true);
      root?.removeEventListener("focusin", onFocus);
    };
  }, [deck]);
  return useCallback(() => holdDraft(deck()), [deck]);
}
