import type { RefObject } from "react";
import { useIsomorphicLayoutEffect } from "../../layout/tier.ts";
import { scopeOf } from "./focus-scope.ts";

/** A panel closing with focus inside it gives the focus to the button that opens it. */
export function useReturnFocus(panel: RefObject<HTMLElement | null>, name: string): void {
  useIsomorphicLayoutEffect(() => {
    const element = panel.current;
    // Asked now: by the time of the cleanup the panel may be out of its root.
    const scope = element && scopeOf(element);
    return () => {
      if (!element?.contains(scope!.activeElement)) return;
      element
        .closest("[data-distill-slides-ui]")
        ?.querySelector<HTMLElement>(`[data-distill-slides-toggle="${name}"]`)
        ?.focus();
    };
  }, [panel, name]);
}
