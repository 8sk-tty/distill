/** The screen filter bar (ADR 0002 D-5). It shows the values it is given and reports changes. */
import type { ParsedDocument } from "@8sk-tty/distill-schema";
import { type RefObject, useId, useRef, useState } from "react";
import type { Messages } from "../internal/contracts.ts";
import { type CheckedFilter, emptyValue, isEmpty } from "../internal/filter-state.ts";
import type { DistillState, FilterValue, Tier } from "../types.ts";
import { BARE_FIELDSET, BUTTON, FOCUS_RING } from "./classes.ts";
import { DateRangeFilter } from "./date-range.tsx";
import { filterLabel } from "./label.ts";
import { MultiFilter } from "./multi.tsx";
import { barFilters } from "./options.ts";
import { SearchFilter } from "./search.tsx";
import { SelectFilter } from "./select.tsx";

export interface FilterBarProps {
  document: ParsedDocument;
  values: DistillState["filters"];
  setFilter(id: string, value: FilterValue): void;
  setFilters?(changes: readonly (readonly [id: string, value: FilterValue])[]): void;
  tier: Tier;
  messages: Messages;
}

function control(
  filter: CheckedFilter,
  value: FilterValue | undefined,
  messages: Messages,
  onChange: (value: FilterValue) => void,
  bar: RefObject<HTMLElement | null>,
) {
  const label = filterLabel(filter);
  const text = typeof value === "string" ? value : "";
  switch (filter.type) {
    case "select":
      return (
        <SelectFilter
          label={label}
          options={filter.options ?? []}
          value={text}
          allLabel={messages.filterAll}
          onChange={onChange}
        />
      );
    case "multi_select":
      return (
        <MultiFilter
          label={label}
          options={filter.options ?? []}
          value={Array.isArray(value) ? value : []}
          messages={messages}
          onChange={onChange}
          bar={bar}
        />
      );
    case "date_range":
      return (
        <DateRangeFilter
          label={label}
          value={typeof value === "object" && !Array.isArray(value) ? value : {}}
          messages={messages}
          onChange={onChange}
        />
      );
    case "search":
      return (
        <SearchFilter
          label={label}
          value={text}
          placeholder={messages.filterSearchPlaceholder}
          onChange={onChange}
        />
      );
    default:
      return null;
  }
}

/** One control per filter; at the narrow tier they are collapsed behind a button. */
export function FilterBar(props: FilterBarProps) {
  const { document, values, setFilter, setFilters, tier, messages } = props;
  const [open, setOpen] = useState(false);
  const bar = useRef<HTMLFieldSetElement>(null);
  const controlsId = useId();
  const filters = barFilters(document);
  if (filters.length === 0) return null;

  const valueOf = (id: string) => (values && Object.hasOwn(values, id) ? values[id] : undefined);
  const active = filters.filter((f) => !isEmpty(f.type, valueOf(f.id)));
  const narrow = tier === "narrow";
  const clearAll = () => {
    const cleared = active.map((f) => [f.id, emptyValue(f.type)] as const);
    // The button disappears with the last restriction: the focus moves to the bar. Before the
    // change, so that a draft that stops it (slides) keeps the focus it takes.
    bar.current?.focus();
    if (setFilters) setFilters(cleared);
    else for (const [id, value] of cleared) setFilter(id, value);
  };

  return (
    <fieldset
      ref={bar}
      aria-label={messages.filtersLabel}
      tabIndex={-1}
      className={`${BARE_FIELDSET} ds:mb-4 ds:flex ds:flex-col ds:gap-3 ds:text-(color:--ds-fg) ${FOCUS_RING}`}
    >
      {narrow && (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={controlsId}
          onClick={() => setOpen(!open)}
          className={`${BUTTON} ds:w-full`}
        >
          <span>{open ? messages.filtersHide : messages.filtersShow}</span>
          {active.length > 0 && (
            <span>{messages.filtersActiveCount.replace("{count}", String(active.length))}</span>
          )}
        </button>
      )}
      {/* No display class here: it would win over `hidden`. */}
      <div id={controlsId} hidden={narrow && !open}>
        <div
          className={
            narrow ? "ds:flex ds:flex-col ds:gap-3" : "ds:flex ds:flex-wrap ds:items-start ds:gap-3"
          }
        >
          {filters.map((f) => (
            <div key={`${f.type}:${f.id}`} className="ds:min-w-[10rem] ds:max-w-full">
              {control(f, valueOf(f.id), messages, (value) => setFilter(f.id, value), bar)}
            </div>
          ))}
          {active.length > 0 && (
            <button
              type="button"
              onClick={clearAll}
              className={narrow ? BUTTON : `${BUTTON} ds:mt-6`}
            >
              {messages.filterClearAll}
            </button>
          )}
        </div>
      </div>
    </fieldset>
  );
}
