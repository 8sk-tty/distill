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
  /** Focus is in an input or `contenteditable`: every key belongs to it. */
  editable: boolean;
  /** Focus is on a control that Space activates. */
  interactive: boolean;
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
  if (event.key === " ") {
    if (context.interactive) return undefined;
    return event.shiftKey ? "prev" : "next";
  }
  const toggle = TOGGLES[event.key.toLowerCase()];
  if (toggle) return event.repeat ? undefined : toggle;
  return MOVES[event.key];
}
