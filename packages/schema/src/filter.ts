import { z } from "zod";
import { isCellValueValid, type Column, type ColumnType } from "./dataset.ts";
import { SEARCH_MAX_CODE_POINTS } from "./filter-state.ts";
import { isLongerThan } from "./limits.ts";

export const filterValueSchema = z.union([
  z.string(),
  z.array(z.string()),
  z.strictObject({ from: z.string().optional(), to: z.string().optional() }),
]);

/**
 * The value of a filter: a string (`select`, `search`), a list (`multi_select`) or a range of
 * `YYYY-MM-DD` dates with either end optional (`date_range`).
 */
export type FilterValue = z.output<typeof filterValueSchema>;

/** Filter wire shape, defined in v0.1 and applied from v0.2 (ADR 0002). No `x-*` keys. */
export const filterSchema = z.strictObject({
  id: z.string().min(1),
  type: z.enum(["select", "multi_select", "date_range", "search"]),
  label: z.string().optional(),
  options: z.array(z.string()).optional(),
  defaultValue: filterValueSchema.optional(),
  bindings: z.array(z.strictObject({ dataset: z.string().min(1), field: z.string().min(1) })),
});

export type Filter = z.output<typeof filterSchema>;

const BINDABLE: Record<Filter["type"], readonly ColumnType[]> = {
  select: ["string", "number"],
  multi_select: ["string", "number"],
  date_range: ["date", "datetime"],
  search: ["string"],
};

const JSON_NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/;

/** The first option of a list that is not a number (`null`: all are), read once per list. */
const notNumbers = new WeakMap<readonly string[], string | null>();

function firstNotNumber(options: readonly string[]): string | null {
  let found = notNumbers.get(options);
  if (found === undefined) {
    found = options.find((o) => !JSON_NUMBER.test(o) || !Number.isFinite(Number(o))) ?? null;
    notNumbers.set(options, found);
  }
  return found;
}

/** Why `filter` cannot be bound to `column` (ADR 0002 D-5), or undefined when it can. */
export function bindingProblem(filter: Filter, column: Column): string | undefined {
  if (!BINDABLE[filter.type].includes(column.type))
    return `a ${filter.type} filter cannot filter the ${column.type} column "${column.key}"`;
  if (column.type !== "number") return undefined;
  const bad = filter.options ? firstNotNumber(filter.options) : null;
  return bad === null
    ? undefined
    : `option "${bad}" is not a number, but column "${column.key}" is`;
}

const notAnOption = (value: string) => `"${value}" is not one of the options`;

/** Why `value` cannot be the default of `filter`, or undefined when it can. */
export function defaultValueProblem(filter: Filter, value: FilterValue): string | undefined {
  // An empty list of options counts as none. An empty value means "nothing selected".
  const options = filter.options?.length ? new Set(filter.options) : undefined;
  switch (filter.type) {
    case "search":
      if (typeof value !== "string") return "a search filter takes a string";
      return isLongerThan(value, SEARCH_MAX_CODE_POINTS)
        ? `a search filter takes at most ${SEARCH_MAX_CODE_POINTS} characters`
        : undefined;
    case "select":
      if (typeof value !== "string") return "a select filter takes a string";
      return value !== "" && options && !options.has(value) ? notAnOption(value) : undefined;
    case "multi_select": {
      if (!Array.isArray(value)) return "a multi_select filter takes an array of strings";
      const bad = options && value.find((v) => !options.has(v));
      return bad === undefined ? undefined : notAnOption(bad);
    }
    case "date_range": {
      if (typeof value !== "object" || Array.isArray(value))
        return "a date_range filter takes { from, to }";
      const { from, to } = value;
      const bad = [from, to].find((d) => d !== undefined && !isCellValueValid("date", d));
      if (bad !== undefined) return `"${bad}" is not a YYYY-MM-DD date`;
      return from !== undefined && to !== undefined && from > to ? "from is after to" : undefined;
    }
  }
}
