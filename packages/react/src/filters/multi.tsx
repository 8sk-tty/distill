import { type KeyboardEvent, useId, useRef, useState } from "react";
import type { Messages } from "../internal/contracts.ts";
import { IconChevronDown } from "../ui/icons.tsx";
import { BARE_FIELDSET, BUTTON, COLUMN, FOCUS_RING, LABEL } from "./classes.ts";

export interface MultiFilterProps {
  label: string;
  options: readonly string[];
  value: readonly string[];
  messages: Messages;
  onChange(value: string[]): void;
}

/** A button that opens a list of checkboxes below it. */
export function MultiFilter({ label, options, value, messages, onChange }: MultiFilterProps) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const labelId = `${id}label`;
  const summaryId = `${id}summary`;
  const listId = `${id}list`;
  const picked = new Set(value);
  // a checkbox for an empty string would have no name
  const shown = options.filter((o) => o !== "");

  const closeOnEscape = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !open) return;
    event.preventDefault();
    event.stopPropagation();
    setOpen(false);
    button.current?.focus();
  };
  const toggle = (option: string, checked: boolean) =>
    onChange(options.filter((o) => (o === option ? checked : picked.has(o))));

  return (
    <div className={COLUMN}>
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
        onKeyDown={closeOnEscape}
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
                  onKeyDown={closeOnEscape}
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
