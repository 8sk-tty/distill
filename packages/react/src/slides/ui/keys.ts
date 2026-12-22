// The keys of slides on screen (m4.md 3.5), as a pure mapping.
export type KeyAction =
  | "next"
  | "prev"
  | "first"
  | "last"
  | "present"
  | "overview"
  | "notes"
  | "escape";

export type KeyInput = Pick<
  KeyboardEvent,
  | "key"
  | "shiftKey"
  | "ctrlKey"
  | "metaKey"
  | "altKey"
  | "repeat"
  | "isComposing"
  | "defaultPrevented"
>;

export interface KeyContext {
  /** Focus is in an input, `contenteditable` or an open edit form: every key belongs to it. */
  editable: boolean;
  /** Focus is on a control that Space activates. */
  interactive: boolean;
  /** Focus is in a row of tabs (a switch on a slide): the keys the tabs use belong to it. */
  tablist: boolean;
}

// The form's buttons count too: keys inside an open form belong to it, changed or not.
const EDITABLE =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [data-distill-edit-form]';
const INTERACTIVE = 'button, a[href], summary, [role="button"], [role="menuitem"], [role="radio"]';

// The keys a row of tabs moves with (ui/choice-keys.ts), and Space, which its buttons take.
const TAB_KEYS = new Set(["ArrowLeft", "ArrowRight", "Home", "End", " "]);

export function keyContext(element: Pick<Element, "closest"> | null): KeyContext {
  return {
    editable: element?.closest(EDITABLE) != null,
    interactive: element?.closest(INTERACTIVE) != null,
    tablist: element?.closest('[role="tablist"]') != null,
  };
}

const MOVES: Record<string, KeyAction> = {
  ArrowRight: "next",
  PageDown: "next",
  ArrowLeft: "prev",
  PageUp: "prev",
  Home: "first",
  End: "last",
  Escape: "escape",
};

const TOGGLES: Record<string, KeyAction> = { f: "present", g: "overview", n: "notes" };

export function keyAction(event: KeyInput, context: KeyContext): KeyAction | undefined {
  if (event.defaultPrevented || event.isComposing || context.editable) return undefined;
  if (event.ctrlKey || event.metaKey || event.altKey) return undefined;
  if (context.tablist && TAB_KEYS.has(event.key)) return undefined;
  if (event.key === " ") {
    if (context.interactive) return undefined;
    return event.shiftKey ? "prev" : "next";
  }
  const toggle = TOGGLES[event.key.toLowerCase()];
  if (toggle) return event.repeat ? undefined : toggle;
  return MOVES[event.key];
}
