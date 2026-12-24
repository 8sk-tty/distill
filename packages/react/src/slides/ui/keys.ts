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
  /** Focus is on a box that scrolls sideways (a wide heatmap or table): Left and Right scroll it. */
  scroller: boolean;
  /** Focus is on the input that traces a chart's points: the keys that move it belong to it, the others do not. */
  trace: boolean;
}

// The form's buttons count too: keys inside an open form belong to it, changed or not.
const EDITABLE =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [data-distill-edit-form]';
const INTERACTIVE = 'button, a[href], summary, [role="button"], [role="menuitem"], [role="radio"]';

// The keys a row of tabs moves with (ui/choice-keys.ts), and Space, which its buttons take.
const TAB_KEYS = new Set(["ArrowLeft", "ArrowRight", "Home", "End", " "]);

// The input of a chart's keyboard trace (blocks/chart/trace-input.tsx) and the keys that move it.
const TRACE = "[data-distill-chart-trace]";
const TRACE_KEYS = new Set([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "PageUp",
  "PageDown",
  "Home",
  "End",
]);

const SCROLLER = "[data-distill-chart-scroller], [data-distill-table-scroller]";
const SCROLL_KEYS = new Set(["ArrowLeft", "ArrowRight"]);

type Focused = Pick<Element, "closest"> &
  Partial<Pick<Element, "matches" | "scrollWidth" | "clientWidth">>;

export function keyContext(element: Focused | null): KeyContext {
  const trace = element?.matches?.(TRACE) === true;
  return {
    trace,
    editable: !trace && element?.closest(EDITABLE) != null,
    interactive: element?.closest(INTERACTIVE) != null,
    tablist: element?.closest('[role="tablist"]') != null,
    // The box of a table takes the focus also when all of it is in view.
    scroller:
      element?.matches?.(SCROLLER) === true &&
      (element.scrollWidth ?? 0) > (element.clientWidth ?? 0),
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
  if (context.trace && TRACE_KEYS.has(event.key)) return undefined;
  if (context.scroller && SCROLL_KEYS.has(event.key)) return undefined;
  if (event.key === " ") {
    if (context.interactive) return undefined;
    return event.shiftKey ? "prev" : "next";
  }
  const toggle = TOGGLES[event.key.toLowerCase()];
  if (toggle) return event.repeat ? undefined : toggle;
  return MOVES[event.key];
}
