import type { RefObject } from "react";
import { useIsomorphicLayoutEffect } from "../../layout/tier.ts";

/** A panel closing with focus inside it gives the focus to the button that opens it. */
export function useReturnFocus(panel: RefObject<HTMLElement | null>, name: string): void {
  useIsomorphicLayoutEffect(() => {
    const element = panel.current;
    return () => {
      if (!element?.contains(document.activeElement)) return;
      element
        .closest("[data-distill-slides-ui]")
        ?.querySelector<HTMLElement>(`[data-distill-slides-toggle="${name}"]`)
        ?.focus();
    };
  }, [panel, name]);
}
