// A move, presenting or closing the notes would take an edit form away and lose what was typed in it
// (M4 assumption A-15). The form says nothing about its draft in the DOM, so the text each field had when
// the focus first came to its form is what it is compared with.
import { useEffect, useState } from "react";

const FORM = "form[data-distill-edit-form]";

/** The returned function focuses the first changed field of the deck's forms; false when there is none. */
export function useDraftGuard(deck: () => Element | null | undefined): () => boolean {
  const [{ opened, hold }] = useState(() => {
    const texts = new WeakMap<HTMLTextAreaElement, string>();
    return {
      opened: texts,
      hold(): boolean {
        const fields = deck()?.querySelectorAll<HTMLTextAreaElement>(`${FORM} textarea`) ?? [];
        for (const field of fields) {
          const before = texts.get(field);
          if (before === undefined || field.value === before) continue;
          // Never hidden behind a preview tab: slides on screen always lay the form out wide.
          field.focus();
          return true;
        }
        return false;
      },
    };
  });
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
  }, [deck, opened]);
  return hold;
}
