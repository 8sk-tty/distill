/**
 * What makes a table row or a KPI item answer a click and Enter for `onBlockClick` (design v1/m5.md
 * 3.4). Only an element that was given the result is focusable, so without a handler nothing changes.
 */
import type { KeyboardEvent, MouseEvent } from "react";

/** A click that lands on one of these belongs to the control, not to the row. */
export const CONTROLS = "a[href], button, input, select, textarea, summary, label";

/**
 * The selection's ranges with their ends inside the shadow root, for the browsers that have no
 * `ShadowRoot.getSelection` (Safari, Firefox); `undefined` where `getComposedRanges` is missing too.
 */
function shadowRanges(selection: Selection, root: Node): StaticRange[] | undefined {
  const { getComposedRanges } = selection as unknown as {
    getComposedRanges?(...args: unknown[]): StaticRange[];
  };
  if (!getComposedRanges) return undefined;
  try {
    return getComposedRanges.call(selection, { shadowRoots: [root] });
  } catch {
    // The first form of the method took the roots themselves.
    return getComposedRanges.call(selection, root);
  }
}

/** A drag that selected text of the element ends in a click on it; that is not an activation. */
function selectsText(element: Element): boolean {
  // A shadow root has its own selection where the browser offers it (Chromium).
  const root = element.getRootNode() as Node & {
    host?: Element;
    getSelection?(): Selection | null;
  };
  const own = root.getSelection?.();
  const selection = own ?? element.ownerDocument.getSelection();
  if (!selection) return false;
  const composed = !own && root.host ? shadowRanges(selection, root) : undefined;
  if (composed)
    return composed.some((ends) => {
      // Not `selection.isCollapsed`: from the document, a selection in a shadow root can look like a caret.
      const range = element.ownerDocument.createRange();
      range.setStart(ends.startContainer, ends.startOffset);
      range.setEnd(ends.endContainer, ends.endOffset);
      return !range.collapsed && range.intersectsNode(element);
    });
  if (selection.isCollapsed) return false;
  for (let i = 0; i < selection.rangeCount; i++)
    if (selection.getRangeAt(i).intersectsNode(element)) return true;
  return false;
}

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
      // Only a control inside the element: the host may put the whole renderer in a label or a link.
      const control = (event.target as Element).closest(CONTROLS);
      if (control && event.currentTarget.contains(control)) return;
      if (selectsText(event.currentTarget)) return;
      emit(event.nativeEvent);
    },
    onKeyDown(event) {
      // Enter on the element itself: a focused control inside it keeps its own Enter.
      if (event.key !== "Enter" || event.repeat || event.target !== event.currentTarget) return;
      // Before the handler: if it moves the focus, this key press must not reach the new element.
      event.preventDefault();
      emit(event.nativeEvent);
    },
  };
}

/** The look of an element that has an `activation`. The outline is inside: scrollers clip outside. */
export const ACTIVATABLE =
  "ds:cursor-pointer ds:focus-visible:outline-2 ds:focus-visible:-outline-offset-2 ds:focus-visible:outline-(color:--ds-ring)";
