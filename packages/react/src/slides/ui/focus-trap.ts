import { useEffect } from "react";
import { scopeOf } from "./focus-scope.ts";

const FOCUSABLE =
  'a[href], button, input, select, textarea, summary, [tabindex], [contenteditable]:not([contenteditable="false"])';

const reachable = (element: HTMLElement) =>
  element.tabIndex >= 0 &&
  !element.matches(":disabled") &&
  element.closest("[inert]") === null &&
  element.getClientRects().length > 0 &&
  getComputedStyle(element).visibility !== "hidden";

/**
 * While the overlay covers the page, Tab goes round inside the deck. Every Tab is moved here:
 * Safari does not reach buttons by Tab on its own.
 */
export function useFocusTrap(active: boolean, deck: () => Element | null | undefined): void {
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const within = deck();
      if (event.key !== "Tab" || event.defaultPrevented || !within) return;
      const all = [...within.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(reachable);
      if (all.length === 0) return;
      event.preventDefault();
      const at = all.indexOf(scopeOf(within).activeElement as HTMLElement);
      const step = event.shiftKey ? -1 : 1;
      const next = at < 0 ? (event.shiftKey ? all.length - 1 : 0) : at + step;
      all[(next + all.length) % all.length]!.focus();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [active, deck]);
}
