import type { ChoiceProps } from "../internal/contracts.ts";
import { IconChevronDown } from "./icons.tsx";

/** Native `<select>` (best mobile behaviour, native keyboard); the chevron is drawn on top. */
export function Select({ label, items, value, onChange }: ChoiceProps) {
  return (
    <div className="ds:relative ds:inline-block ds:max-w-full ds:text-(color:--ds-fg)">
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="ds:m-0 ds:min-h-[44px] ds:min-w-[44px] ds:w-full ds:max-w-full ds:cursor-pointer ds:appearance-none ds:truncate ds:rounded-(--ds-radius) ds:border ds:border-solid ds:border-(color:--ds-border) ds:bg-(--ds-card) ds:py-0 ds:pr-10 ds:pl-3 ds:text-sm ds:text-(color:--ds-card-fg) ds:[font:inherit] ds:focus-visible:outline-2 ds:focus-visible:outline-offset-2 ds:focus-visible:outline-(color:--ds-ring)"
      >
        {items.map((i) => (
          <option key={i.id} value={i.id}>
            {i.label}
          </option>
        ))}
      </select>
      <span
        aria-hidden="true"
        className="ds:pointer-events-none ds:absolute ds:inset-y-0 ds:right-3 ds:flex ds:items-center ds:text-(color:--ds-muted-fg)"
      >
        <IconChevronDown />
      </span>
    </div>
  );
}
