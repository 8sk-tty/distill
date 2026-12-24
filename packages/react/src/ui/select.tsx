import { useContext, useRef } from "react";
import { DraftHoldContext } from "../filters/draft-hold.ts";
import type { ChoiceProps } from "../internal/contracts.ts";
import { IconChevronDown } from "./icons.tsx";

/** Native `<select>` (best mobile behaviour, native keyboard); the chevron is drawn on top. */
export function Select({ label, items, value, onChange }: ChoiceProps) {
  const heldDraft = useContext(DraftHoldContext);
  /** The last thing that touched the select was a key, not the pointer. */
  const keyed = useRef(false);
  return (
    <div className="ds:relative ds:inline-block ds:max-w-full ds:text-(color:--ds-fg)">
      <select
        aria-label={label}
        value={value}
        onKeyDown={() => (keyed.current = true)}
        onPointerDown={() => (keyed.current = false)}
        onBlur={() => (keyed.current = false)}
        onChange={(e) => {
          // Some platforms change a closed select at the first letter typed. With a draft open, that
          // is refused where it is (React puts the applied value back): moving the focus to the draft
          // would send the rest of the typing into it.
          if (keyed.current && heldDraft()) return;
          onChange(e.target.value);
        }}
        className="ds:m-0 ds:min-h-[44px] ds:min-w-[44px] ds:w-full ds:max-w-full ds:cursor-pointer ds:appearance-none ds:truncate ds:rounded-(--ds-radius) ds:border ds:border-solid ds:border-(color:--ds-muted-fg) ds:bg-(--ds-card) ds:py-0 ds:pe-10 ds:ps-3 ds:text-sm ds:text-(color:--ds-card-fg) ds:[font:inherit] ds:focus-visible:outline-2 ds:focus-visible:outline-offset-2 ds:focus-visible:outline-(color:--ds-ring)"
      >
        {items.map((i) => (
          <option key={i.id} value={i.id}>
            {i.label}
          </option>
        ))}
      </select>
      <span
        aria-hidden="true"
        className="ds:pointer-events-none ds:absolute ds:inset-y-0 ds:end-3 ds:flex ds:items-center ds:text-(color:--ds-muted-fg)"
      >
        <IconChevronDown />
      </span>
    </div>
  );
}
