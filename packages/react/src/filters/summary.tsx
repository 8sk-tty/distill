/** The applied-filter summary (ADR 0002 D-5): what report mode and print show instead of the bar. */
import type { ParsedDocument } from "@8sk-tty/distill-schema";
import { createElement, Fragment, type ReactNode } from "react";
import type { Messages } from "../internal/contracts.ts";
import { type CheckedFilter, isEmpty } from "../internal/filter-state.ts";
import type { DistillState, FilterValue, Formatters } from "../types.ts";
import { Bdi } from "../ui/bdi.tsx";
import { filterLabel } from "./label.ts";
import { barFilters } from "./options.ts";

export interface FilterSummaryProps {
  document: ParsedDocument;
  values: DistillState["filters"];
  formatters: Formatters;
  messages: Messages;
}

/**
 * The template with its placeholders replaced. Split once, so a `{value}` inside a label or a value
 * stays as typed.
 */
function fill(template: string, parts: Record<string, ReactNode>): ReactNode {
  const pieces = template
    .split(/\{(\w+)\}/)
    // Text and names take turns.
    .map((piece, i) =>
      i % 2 === 0 ? piece : Object.hasOwn(parts, piece) ? parts[piece] : `{${piece}}`,
    );
  return createElement(Fragment, null, ...pieces);
}

/** As an array of children: a host may allow more values than a call takes arguments. */
function join(items: readonly ReactNode[], separator: string): ReactNode {
  return items.map((item, i) => (
    <Fragment key={i}>
      {i > 0 && separator}
      {item}
    </Fragment>
  ));
}

/** A label or one value: a right-to-left one must not move the marks and items after it. */
const isolated = (text: string) => <Bdi>{text}</Bdi>;

function valueText(
  type: CheckedFilter["type"],
  value: FilterValue,
  formatters: Formatters,
  messages: Messages,
): ReactNode {
  if (Array.isArray(value)) return join(value.map(isolated), messages.conditionValueSeparator);
  if (typeof value === "string") {
    const own = isolated(value);
    return type === "search" ? fill(messages.conditionSearch, { value: own }) : own;
  }
  // `formatters.date` reads YYYY-MM-DD as a calendar day: no time zone can move it.
  const day = (date: string | undefined) => date !== undefined && isolated(formatters.date(date));
  const from = day(value.from);
  const to = day(value.to);
  if (!from) return fill(messages.conditionDateTo, { to });
  if (!to) return fill(messages.conditionDateFrom, { from });
  return fill(messages.conditionDateRange, { from, to });
}

export function FilterSummary({ document, values, formatters, messages }: FilterSummaryProps) {
  const items = barFilters(document).flatMap((filter) => {
    const value = values && Object.hasOwn(values, filter.id) ? values[filter.id] : undefined;
    if (value === undefined || isEmpty(filter.type, value)) return [];
    const item = fill(messages.conditionItem, {
      label: isolated(filterLabel(filter)),
      value: valueText(filter.type, value, formatters, messages),
    });
    return [item];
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
      <span>{join(items, messages.conditionSeparator)}</span>
    </p>
  );
}
