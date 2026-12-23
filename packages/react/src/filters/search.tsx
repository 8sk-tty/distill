import { useContext, useEffect, useRef, useState } from "react";
import { composing } from "../internal/composing.ts";
import { SEARCH_MAX_CODE_POINTS, UNSAFE_TEXT } from "../internal/filter-state.ts";
import { focusDraft } from "../slides/ui/draft-guard.ts";
import { COLUMN, FIELD, LABEL } from "./classes.ts";
import { DraftHoldContext } from "./draft-hold.ts";

export const SEARCH_DEBOUNCE_MS = 300;

interface Timers {
  set(run: () => void, ms: number): unknown;
  clear(id: unknown): void;
}

const browserTimers: Timers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

/** Sends the last pushed value once nothing has been pushed for `ms`. */
export function createDebouncer<T>(
  send: (value: T) => void,
  ms: number,
  timers: Timers = browserTimers,
) {
  let pending: { value: T; timer: unknown } | undefined;
  const cancel = () => {
    if (pending) timers.clear(pending.timer);
    pending = undefined;
  };
  const flush = () => {
    const next = pending;
    cancel();
    if (next) send(next.value);
  };
  return {
    push(value: T) {
      cancel();
      pending = { value, timer: timers.set(flush, ms) };
    },
    flush,
    cancel,
  };
}

const UNSAFE_EVERYWHERE = new RegExp(UNSAFE_TEXT, "g");

/** The typed or pasted text, cut down to what the value check accepts. */
export function searchText(raw: string): string {
  const text = raw.replace(UNSAFE_EVERYWHERE, "");
  return [...text].slice(0, SEARCH_MAX_CODE_POINTS).join("");
}

/** Whitespace only and nothing are the same search. */
const sameSearch = (a: string, b: string) => a === b || (a.trim() === "" && b.trim() === "");

export interface SearchFilterProps {
  label: string;
  value: string;
  placeholder: string;
  onChange(value: string): void;
}

export function SearchFilter({ label, value, placeholder, onChange }: SearchFilterProps) {
  const [text, setText] = useState(value);
  const [leaves, setLeaves] = useState(0);
  /** The last value sent or received, so the echo of our own change does not undo newer typing. */
  const seen = useRef({ value, leaves });
  const send = useRef(onChange);
  const heldDraft = useContext(DraftHoldContext);
  const held = useRef(heldDraft);
  const [debouncer] = useState(() =>
    createDebouncer((next: string) => {
      // Not applied over an unsaved draft: the box shows the value again when it is left.
      if (held.current()) return;
      seen.current.value = next;
      send.current(next);
    }, SEARCH_DEBOUNCE_MS),
  );

  useEffect(() => {
    send.current = onChange;
    held.current = heldDraft;
  });
  useEffect(() => debouncer.cancel, [debouncer]);
  // Follow a value that was changed from outside. When the focus leaves, show the value even if
  // it is not what was typed (a controlled parent can refuse a change).
  useEffect(() => {
    const left = seen.current.leaves !== leaves;
    seen.current.leaves = leaves;
    if (!left && sameSearch(seen.current.value, value)) return;
    seen.current.value = value;
    debouncer.cancel();
    setText(value);
  }, [value, leaves, debouncer]);

  return (
    <label className={COLUMN}>
      <span className={LABEL}>{label}</span>
      <input
        type="search"
        value={text}
        placeholder={placeholder}
        onChange={(e) => {
          const next = searchText(e.target.value);
          setText(next);
          debouncer.push(next);
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          const field = heldDraft();
          if (!field) return debouncer.flush();
          // Refused: the draft takes the focus. An Enter that only ends an IME composition is not one.
          if (composing(e) || sameSearch(text, value)) return;
          // Or the same key press breaks a line in the field that now has the focus.
          e.preventDefault();
          debouncer.cancel();
          setText(value);
          focusDraft(field);
        }}
        onBlur={() => {
          debouncer.flush();
          setLeaves((n) => n + 1);
        }}
        className={FIELD}
      />
    </label>
  );
}
