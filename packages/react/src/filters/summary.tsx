/** The applied-filter summary (ADR 0002 D-5): what report mode and print show instead of the bar. */
import type { ParsedDocument } from "@8sk-tty/distill-schema";
import type { Messages } from "../internal/contracts.ts";
import { type CheckedFilter, isEmpty } from "../internal/filter-state.ts";
import type { DistillState, FilterValue, Formatters } from "../types.ts";
import { filterLabel } from "./label.ts";
import { barFilters } from "./options.ts";

export interface FilterSummaryProps {
  document: ParsedDocument;
  values: DistillState["filters"];
  formatters: Formatters;
  messages: Messages;
}

/** One pass with a function, so a `{value}` or `$&` inside a label or a value stays as typed. */
function fill(template: string, parts: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    Object.hasOwn(parts, name) ? parts[name]! : placeholder,
  );
}

function valueText(
  type: CheckedFilter["type"],
  value: FilterValue,
  formatters: Formatters,
  messages: Messages,
): string {
  if (Array.isArray(value)) return value.join(messages.conditionValueSeparator);
  if (typeof value === "string") {
    return type === "search" ? fill(messages.conditionSearch, { value }) : value;
  }
  // `formatters.date` reads YYYY-MM-DD as a calendar day: no time zone can move it.
  const from = value.from === undefined ? undefined : formatters.date(value.from);
  const to = value.to === undefined ? undefined : formatters.date(value.to);
  if (from === undefined) return fill(messages.conditionDateTo, { to: to ?? "" });
  if (to === undefined) return fill(messages.conditionDateFrom, { from });
  return fill(messages.conditionDateRange, { from, to });
}

export function FilterSummary({ document, values, formatters, messages }: FilterSummaryProps) {
  const items = barFilters(document).flatMap((filter) => {
    const value = values && Object.hasOwn(values, filter.id) ? values[filter.id] : undefined;
    if (value === undefined || isEmpty(filter.type, value)) return [];
    return fill(messages.conditionItem, {
      label: filterLabel(filter),
      value: valueText(filter.type, value, formatters, messages),
    });
  });
  if (items.length === 0) return null;
  return (
    <p
      data-distill-filter-summary=""
      className="ds:m-0 ds:mb-4 ds:min-w-0 ds:text-sm ds:wrap-anywhere ds:text-(color:--ds-fg)"
    >
      <span className="ds:font-medium ds:text-(color:--ds-muted-fg)">
        {messages.conditionsLabel}
      </span>{" "}
      <span>{items.join(messages.conditionSeparator)}</span>
    </p>
  );
}
