import { useEffect, useRef } from "react";

const MIN_PX = 50;

/** +1 for the next slide, -1 for the previous one, 0 for a drag that is no swipe. */
export function swipeStep(dx: number, dy: number): -1 | 0 | 1 {
  if (Math.abs(dx) < MIN_PX || Math.abs(dx) <= Math.abs(dy)) return 0;
  return dx < 0 ? 1 : -1;
}

/**
 * Left and right swipes of a finger or a pen on the slide, outside an open edit form. The element
 * needs `touch-action: pan-y`, or the browser cancels the pointer to scroll.
 */
export function useSwipe(element: HTMLElement | null, move: (step: -1 | 1) => void): void {
  const latest = useRef(move);
  latest.current = move;
  useEffect(() => {
    if (!element) return;
    let start: { id: number; x: number; y: number } | undefined;
    const down = (event: PointerEvent) => {
      if (event.pointerType === "mouse" || !event.isPrimary) return;
      // A drag inside an open form (selecting text) belongs to the form, changed or not.
      if ((event.target as Element).closest("[data-distill-edit-form]")) return;
      start = { id: event.pointerId, x: event.clientX, y: event.clientY };
    };
    const up = (event: PointerEvent) => {
      if (start?.id !== event.pointerId) return;
      const step = swipeStep(event.clientX - start.x, event.clientY - start.y);
      start = undefined;
      if (step) latest.current(step);
    };
    const cancel = () => {
      start = undefined;
    };
    element.addEventListener("pointerdown", down);
    element.addEventListener("pointerup", up);
    element.addEventListener("pointercancel", cancel);
    return () => {
      element.removeEventListener("pointerdown", down);
      element.removeEventListener("pointerup", up);
      element.removeEventListener("pointercancel", cancel);
    };
  }, [element]);
}
