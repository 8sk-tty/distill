import { useContext, useEffect, useId, useRef, useState } from "react";
import type { Messages } from "../internal/contracts.ts";
import { focusDraft } from "../slides/ui/draft-guard.ts";
import { BARE_FIELDSET, COLUMN, FIELD, LABEL } from "./classes.ts";
import { DraftHoldContext } from "./draft-hold.ts";

type Range = { from?: string; to?: string };
/** The two inputs; `""` is an empty one. */
type Draft = { from: string; to: string };

/** A four-digit year. While one is typed, a date input reports years such as 0002 and 0020. */
const WHOLE_YEAR = /^[1-9]\d{3}-/;

/** Whether the user changed this end to a date whose year is not complete. */
const halfTyped = (date: string, applied: string) =>
  date !== "" && date !== applied && !WHOLE_YEAR.test(date);

/**
 * What to do with the two inputs: `value` is the range to send, absent while a year is still
 * being typed or when the start is after the end. An end that equals the `applied` one was not
 * typed by the user, so its year is taken as it is.
 */
export function rangeEdit(
  from: string,
  to: string,
  applied: Draft = { from: "", to: "" },
): { disordered: boolean; value?: Range } {
  if (halfTyped(from, applied.from) || halfTyped(to, applied.to)) return { disordered: false };
  if (from !== "" && to !== "" && from > to) return { disordered: true };
  return { disordered: false, value: { ...(from && { from }), ...(to && { to }) } };
}

/** What the inputs show once the focus has left: only a draft with an error to show is kept. */
export function draftAfterLeave(draft: Draft, applied: Draft): Draft {
  return rangeEdit(draft.from, draft.to, applied).disordered ? draft : applied;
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
  const heldDraft = useContext(DraftHoldContext);
  const seen = useRef({ from, to, leaves });
  const id = useId();
  const labelId = `${id}label`;
  const errorId = `${id}error`;
  const { disordered } = rangeEdit(draft.from, draft.to, { from, to });

  // Follow the value when it changes. When the focus leaves, also drop an edit that is not
  // applied: half typed, or sent but not taken over (a controlled parent can refuse it).
  useEffect(() => {
    const moved = seen.current.from !== from || seen.current.to !== to;
    const left = seen.current.leaves !== leaves;
    seen.current = { from, to, leaves };
    if (moved) setDraft({ from, to });
    else if (left) setDraft((d) => draftAfterLeave(d, { from, to }));
  }, [from, to, leaves]);

  const edit = (end: "from" | "to", date: string) => {
    const next = { ...draft, [end]: date };
    setDraft(next);
    const { value: range } = rangeEdit(next.from, next.to, { from, to });
    // Not applied over an unsaved draft: the inputs show the value again when they are left.
    if (range && !heldDraft()) onChange(range);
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
          if (group?.contains(e.relatedTarget)) return;
          if (heldDraft()) setDraft({ from, to });
          setLeaves((n) => n + 1);
        }}
        onKeyDown={(e) => {
          const field = e.key === "Enter" ? heldDraft() : undefined;
          if (!field || (draft.from === from && draft.to === to)) return;
          // Refused: the draft takes the focus, without the line break of this key press.
          e.preventDefault();
          setDraft({ from, to });
          focusDraft(field);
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
