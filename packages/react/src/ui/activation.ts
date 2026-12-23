/**
 * What makes a table row or a KPI item answer a click and Enter for `onBlockClick` (design v1/m5.md
 * 3.4). Only an element that was given the result is focusable, so without a handler nothing changes.
 */
import type { KeyboardEvent, MouseEvent } from "react";

/** A click that lands on one of these belongs to the control, not to the row. */
const CONTROLS = "a[href], button, input, select, textarea, summary, label";

export interface Activation {
  tabIndex: 0;
  onClick(event: MouseEvent): void;
  onKeyDown(event: KeyboardEvent): void;
}

export function activation(
  emit: (native: globalThis.MouseEvent | globalThis.KeyboardEvent) => void,
): Activation {
  return {
    tabIndex: 0,
    onClick(event) {
      if ((event.target as Element).closest(CONTROLS)) return;
      emit(event.nativeEvent);
    },
    onKeyDown(event) {
      // Enter on the element itself: a focused control inside it keeps its own Enter.
      if (event.key !== "Enter" || event.repeat || event.target !== event.currentTarget) return;
      emit(event.nativeEvent);
    },
  };
}

/** The look of an element that has an `activation`. The outline is inside: scrollers clip outside. */
export const ACTIVATABLE =
  "ds:cursor-pointer ds:focus-visible:outline-2 ds:focus-visible:-outline-offset-2 ds:focus-visible:outline-(color:--ds-ring)";
