import { useEffect, useId, useRef, useState } from "react";
import type { Messages } from "../internal/contracts.ts";
import { BARE_FIELDSET, COLUMN, FIELD, LABEL } from "./classes.ts";

type Range = { from?: string; to?: string };

/** A four-digit year. While one is typed, a date input reports years such as 0002 and 0020. */
const WHOLE_YEAR = /^[1-9]\d{3}-/;

/**
 * What to do with the two inputs (`""` is an empty one): `value` is the range to send, absent
 * while a year is still being typed or when the start is after the end.
 */
export function rangeEdit(from: string, to: string): { disordered: boolean; value?: Range } {
  if ([from, to].some((d) => d !== "" && !WHOLE_YEAR.test(d))) return { disordered: false };
  if (from !== "" && to !== "" && from > to) return { disordered: true };
  return { disordered: false, value: { ...(from && { from }), ...(to && { to }) } };
}

export interface DateRangeFilterProps {
  label: string;
  value: Range;
  messages: Messages;
  onChange(value: Range): void;
}

export function DateRangeFilter({ label, value, messages, onChange }: DateRangeFilterProps) {
  const from = value.from ?? "";
  const to = value.to ?? "";
  // What the inputs show: it differs from the value while an edit cannot be sent yet.
  const [draft, setDraft] = useState({ from, to });
  const [leaves, setLeaves] = useState(0);
  const seen = useRef({ from, to, leaves });
  const id = useId();
  const labelId = `${id}label`;
  const errorId = `${id}error`;
  const { disordered } = rangeEdit(draft.from, draft.to);

  // Follow the value when it changes. When the focus leaves, also drop an edit that was sent but
  // not taken over (a controlled parent can refuse it).
  useEffect(() => {
    const moved = seen.current.from !== from || seen.current.to !== to;
    const left = seen.current.leaves !== leaves;
    seen.current = { from, to, leaves };
    if (!moved && !left) return;
    setDraft((d) => (moved || rangeEdit(d.from, d.to).value ? { from, to } : d));
  }, [from, to, leaves]);

  const edit = (end: "from" | "to", date: string) => {
    const next = { ...draft, [end]: date };
    setDraft(next);
    const { value: range } = rangeEdit(next.from, next.to);
    if (range) onChange(range);
  };
  const input = (end: "from" | "to", name: string) => (
    <label className={COLUMN}>
      <span className={LABEL}>{name}</span>
      <input
        type="date"
        max="9999-12-31"
        value={draft[end]}
        onChange={(e) => edit(end, e.target.value)}
        onBlur={(e) => {
          // moving between the two inputs is not leaving the filter
          const group = e.currentTarget.closest("fieldset");
          if (!group?.contains(e.relatedTarget)) setLeaves((n) => n + 1);
        }}
        aria-invalid={disordered && end === "to" ? true : undefined}
        aria-describedby={disordered && end === "to" ? errorId : undefined}
        className={`${FIELD} ds:focus-within:outline-2 ds:focus-within:outline-offset-2 ds:focus-within:outline-(color:--ds-ring)`}
      />
    </label>
  );

  return (
    <fieldset aria-labelledby={labelId} className={`${BARE_FIELDSET} ${COLUMN}`}>
      <span id={labelId} className={LABEL}>
        {label}
      </span>
      <div className="ds:flex ds:flex-wrap ds:gap-2">
        {input("from", messages.filterDateFrom)}
        {input("to", messages.filterDateTo)}
      </div>
      {disordered && (
        <span id={errorId} role="alert" className="ds:text-sm ds:text-(color:--ds-fg)">
          {messages.filterDateOrder}
        </span>
      )}
    </fieldset>
  );
}
