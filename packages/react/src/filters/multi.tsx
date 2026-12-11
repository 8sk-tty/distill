import { type RefObject, useEffect, useId, useRef, useState } from "react";
import type { Messages } from "../internal/contracts.ts";
import { IconChevronDown } from "../ui/icons.tsx";
import { BARE_FIELDSET, BUTTON, COLUMN, FOCUS_RING, LABEL } from "./classes.ts";
import { createPressTracker } from "./presses.ts";

export interface MultiFilterProps {
  label: string;
  options: readonly string[];
  value: readonly string[];
  messages: Messages;
  onChange(value: string[]): void;
  /** The filter bar around the control: the one ancestor that may take the focus from it. */
  bar: RefObject<HTMLElement | null>;
}

/** How long after a mouse or pen press ends its `click` may still arrive. */
const CLICK_WAIT_MS = 350;
/** The same for a touch. */
const TOUCH_CLICK_WAIT_MS = 1000;

/** A button that opens a list of checkboxes below it. */
export function MultiFilter({ label, options, value, messages, onChange, bar }: MultiFilterProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const labelId = `${id}label`;
  const summaryId = `${id}summary`;
  const listId = `${id}list`;
  const picked = new Set(value);
  // a checkbox for an empty string would have no name
  const shown = options.filter((o) => o !== "");

  // Close the list once the user is elsewhere; the focus stays where they put it. `focusin`, not
  // blur: Safari focuses nothing on a click inside, and that must not close the list.
  useEffect(() => {
    const control = root.current;
    if (!open || !control) return;
    // A press outside closes the list once its click has arrived. The list is in the page flow:
    // closing earlier would move a button below it away from the pointer, and the click would
    // be lost.
    const presses = createPressTracker();
    let noClick: ReturnType<typeof setTimeout> | undefined;
    const listening = new AbortController();
    const listen = <K extends keyof DocumentEventMap>(
      type: K,
      listener: (event: DocumentEventMap[K]) => void,
    ) =>
      control.ownerDocument.addEventListener(type, listener, {
        capture: true,
        signal: listening.signal,
      });
    const closeIfPressedOutside = () => {
      if (presses.shouldClose()) setOpen(false);
    };
    listen("pointerdown", (event) => {
      clearTimeout(noClick);
      const outside = !event.composedPath().includes(control);
      presses.down(event.pointerId, outside, event.isPrimary, event.pointerType);
    });
    // Not matched by pointer: not every browser gives a `click` a `pointerId`.
    listen("click", closeIfPressedOutside);
    // a touch that turned into a scroll
    listen("pointercancel", (event) => {
      presses.end(event.pointerId);
      closeIfPressedOutside();
    });
    // Some presses have no click (a right click, a drag out of the window, some touches), so the
    // wait for it ends. A touch waits longer: its click can come late.
    listen("pointerup", (event) => {
      presses.end(event.pointerId);
      const wait = event.pointerType === "touch" ? TOUCH_CLICK_WAIT_MS : CLICK_WAIT_MS;
      clearTimeout(noClick); // a second finger lifting: only one close may be pending
      noClick = setTimeout(closeIfPressedOutside, wait);
    });
    // On the document: a key sent to the bar, or to nothing, never passes through the control.
    listen("keydown", (event) => {
      // a native popup can swallow the end of a press; the keyboard must still close the list
      presses.reset();
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const path = event.composedPath();
      const ours =
        path.includes(control) || path[0] === bar.current || path[0] === control.ownerDocument.body;
      if (!ours) return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      button.current?.focus();
    });
    listen("focusin", (event) => {
      const path = event.composedPath();
      // A press on text that takes no focus (a choice's label) focuses the bar.
      if (presses.pressingOutside() || path.includes(control) || path[0] === bar.current) return;
      setOpen(false);
    });
    return () => {
      listening.abort();
      clearTimeout(noClick);
    };
  }, [open, bar]);

  const toggle = (option: string, checked: boolean) =>
    onChange(options.filter((o) => (o === option ? checked : picked.has(o))));

  return (
    <div ref={root} className={COLUMN}>
      <span id={labelId} className={LABEL}>
        {label}
      </span>
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        aria-labelledby={`${labelId} ${summaryId}`}
        onClick={() => setOpen(!open)}
        className={BUTTON}
      >
        <span id={summaryId}>
          {picked.size > 0
            ? messages.filterSelectedCount.replace("{count}", String(picked.size))
            : messages.filterSelectPlaceholder}
        </span>
        <IconChevronDown />
      </button>
      {/* No display class here: it would win over `hidden`. */}
      <fieldset id={listId} aria-labelledby={labelId} hidden={!open} className={BARE_FIELDSET}>
        {open && (
          <div className="ds:flex ds:max-h-64 ds:flex-col ds:overflow-y-auto ds:rounded-(--ds-radius) ds:border ds:border-solid ds:border-(color:--ds-border) ds:bg-(--ds-card) ds:p-1 ds:text-sm ds:text-(color:--ds-card-fg)">
            {shown.length === 0 && <span className="ds:p-2">{messages.filterNoOptions}</span>}
            {shown.map((option) => (
              <label
                key={option}
                className="ds:flex ds:min-h-[44px] ds:min-w-[44px] ds:shrink-0 ds:cursor-pointer ds:items-center ds:gap-2 ds:px-2"
              >
                <input
                  type="checkbox"
                  checked={picked.has(option)}
                  onChange={(e) => toggle(option, e.target.checked)}
                  className={`ds:m-0 ds:size-4 ds:shrink-0 ds:accent-(--ds-primary) ${FOCUS_RING}`}
                />
                <span className="ds:break-all">{option}</span>
              </label>
            ))}
          </div>
        )}
      </fieldset>
    </div>
  );
}
