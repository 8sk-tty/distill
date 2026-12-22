// An insight can be edited where the slide draws it and again in the notes panel, each with a form and a
// draft of its own, and saving one would drop the other. While one of them has the form open, the edit
// controls of the other do nothing but lead to it: the whole row, as a review action changes the text too.
import { useEffect } from "react";

const BLOCK = "[data-distill-block], [data-distill-notes-block]";

export function useOneEditForm(deck: () => Element | null | undefined): void {
  useEffect(() => {
    const root = deck();
    if (!root) return;
    const onClick = (event: Event) => {
      const row = (event.target as Element).closest("[data-distill-edit-actions]");
      const block = row?.closest(BLOCK);
      if (!block) return;
      const id =
        block.getAttribute("data-distill-notes-block") ?? block.getAttribute("data-distill-block");
      for (const form of root.querySelectorAll(
        `form[data-distill-edit-form][data-block-id="${CSS.escape(id!)}"]`,
      )) {
        if (form.closest(BLOCK) === block) continue;
        // Before React hears it: it listens above this element.
        event.stopPropagation();
        form.querySelector("textarea")?.focus();
        return;
      }
    };
    root.addEventListener("click", onClick, true);
    return () => root.removeEventListener("click", onClick, true);
  }, [deck]);
}
