/**
 * Filter state rules of ADR 0002 D-5 (「状態の決め方」 and 「resolver に渡す前の検査」), shared by the
 * renderer and `getInitialQueries`. Everything the host passes in is untrusted: it is copied to plain
 * values and nothing throws. Keys are always written with `Object.defineProperty`, so an id like
 * `__proto__` stays an ordinary key.
 *
 * Checked: the id exists, the value has the shape of the filter's type, and the value itself is
 * usable (one of the choices, a real date range, a short plain search text).
 */
import { isCellValueValid } from "./dataset.ts";
import type { Filter, FilterValue } from "./filter.ts";
import type { FilterState } from "./query.ts";
import { stableStringify } from "./stable-stringify.ts";

/**
 * A filter as the checks need it: `options` already holds the choices of a select / multi_select
 * (see `filtersWithOptions`), and `numeric` says they are compared as numbers.
 */
export type CheckedFilter = Filter & { numeric?: boolean };

type Filters = readonly CheckedFilter[];

/** A warning about one entry of `state.filters`; the renderer reports it as its own diagnostic. */
export interface FilterStateDiagnostic {
  code: "filter_state_unknown" | "filter_state_invalid";
  severity: "warning";
  category: "semantic";
  path: string[];
  message: string;
}

export const SEARCH_MAX_CODE_POINTS = 200;
/** Control characters (C0, DEL, C1) and surrogates without their other half. */
export const UNSAFE_TEXT =
  // oxlint-disable-next-line no-control-regex
  /[\u0000-\u001f\u007f-\u009f]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
/** The number grammar of JSON: what a choice must look like on a number column. */
const JSON_NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/;

/** A symbol, so an unreadable value never passes for a string. */
const UNREADABLE = Symbol("unreadable");

export function define(target: object, key: string, value: unknown): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

/** A plain copy of an untrusted value. Filter values are at most one level deep. */
export function plain(value: unknown, depth = 0): unknown {
  try {
    if (typeof value === "function" || typeof value === "bigint") return UNREADABLE;
    if (typeof value !== "object" || value === null) return value;
    if (depth >= 2) return UNREADABLE;
    if (Array.isArray(value)) return Array.from(value, (v: unknown) => plain(v, depth + 1));
    const copy = {};
    for (const key of Object.keys(value)) {
      define(copy, key, plain((value as Record<string, unknown>)[key], depth + 1));
    }
    return copy;
  } catch {
    return UNREADABLE;
  }
}

/** Own entries of an untrusted `id → value` object, copied to plain values. */
export function entries(input: unknown): [string, unknown][] {
  const read = (key: string): unknown => {
    try {
      return plain((input as Record<string, unknown>)[key]);
    } catch {
      return UNREADABLE;
    }
  };
  try {
    if (typeof input !== "object" || input === null || Array.isArray(input)) return [];
    return Object.keys(input).map((key) => [key, read(key)]);
  } catch {
    return [];
  }
}

/** The value as the filter's type, and what was wrong with it. */
function shape(type: Filter["type"], raw: unknown): { value?: FilterValue; problem?: string } {
  switch (type) {
    case "select":
    case "search":
      return typeof raw === "string" ? { value: raw } : { problem: "expected a string" };
    case "multi_select": {
      if (!Array.isArray(raw)) return { problem: "expected an array of strings" };
      const strings = raw.filter((v): v is string => typeof v === "string");
      if (strings.length === raw.length) return { value: strings };
      return {
        value: strings.length > 0 ? strings : undefined,
        problem: "elements that are not strings were dropped",
      };
    }
    case "date_range": {
      const problem = "expected { from?, to? } with strings";
      if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { problem };
      const range: { from?: string; to?: string } = {};
      for (const [key, v] of Object.entries(raw)) {
        if (v === undefined) continue;
        if ((key !== "from" && key !== "to") || typeof v !== "string") return { problem };
        range[key] = v;
      }
      return { value: range };
    }
    default:
      return { problem: "unknown filter type" };
  }
}

/** Empty values do not filter. Whitespace only counts as empty for a search. */
export function isEmpty(type: Filter["type"], value: FilterValue | undefined): boolean {
  if (value === undefined) return true;
  if (typeof value === "string") return type === "search" ? value.trim() === "" : value === "";
  if (Array.isArray(value)) return value.length === 0;
  return value.from === undefined && value.to === undefined;
}

/** Equal values give equal strings: object keys and the items of a selection have no order. */
export function comparable(value: unknown): string {
  return stableStringify(Array.isArray(value) ? value.map(stableStringify).sort() : value);
}

export function emptyValue(type: Filter["type"]): FilterValue {
  if (type === "multi_select") return [];
  if (type === "date_range") return {};
  return "";
}

function warning(
  code: "filter_state_unknown" | "filter_state_invalid",
  id: string,
  message: string,
): FilterStateDiagnostic {
  return {
    code,
    severity: "warning",
    category: "semantic",
    path: ["state", "filters", id],
    message,
  };
}

/** The number a choice stands for, if it is written as one. */
export function choiceNumber(choice: string): number | undefined {
  const n = JSON_NUMBER.test(choice) ? Number(choice) : Number.NaN;
  return Number.isFinite(n) ? n : undefined;
}

/** Looks a value up among the choices and returns the choice as the document spells it. */
function choiceFinder(filter: CheckedFilter): (value: string) => string | undefined {
  const key = (v: string) => (filter.numeric ? (choiceNumber(v) ?? v) : v);
  const choices = new Map<string | number, string>();
  for (const option of filter.options ?? []) {
    if (!choices.has(key(option))) choices.set(key(option), option);
  }
  return (value) => choices.get(key(value));
}

const isDate = (value: string) => isCellValueValid("date", value);

/**
 * The checks of the value itself, for a value that already has the right shape. An empty value
 * means "cleared" and is not looked up among the choices.
 */
function usable(
  filter: CheckedFilter,
  value: FilterValue,
): { value?: FilterValue; problem?: string } {
  if (typeof value === "string") {
    if (filter.type === "search") {
      if (UNSAFE_TEXT.test(value)) return { problem: "control characters are not allowed" };
      // Counted in code points; a string this long in UTF-16 units cannot fit, so skip the count.
      const tooLong =
        value.length > SEARCH_MAX_CODE_POINTS * 2 || [...value].length > SEARCH_MAX_CODE_POINTS;
      if (tooLong) return { problem: `longer than ${SEARCH_MAX_CODE_POINTS} characters` };
      return { value };
    }
    if (value === "") return { value };
    const choice = choiceFinder(filter)(value);
    return choice === undefined ? { problem: "not one of the options" } : { value: choice };
  }
  if (Array.isArray(value)) {
    const find = choiceFinder(filter);
    const picked = new Set<string>();
    let unknown = false;
    for (const item of value) {
      const choice = find(item);
      if (choice === undefined) unknown = true;
      else picked.add(choice);
    }
    // Distinct choices only, so there are never more than there are options.
    const kept = picked.size > 0 || value.length === 0 ? [...picked] : undefined;
    return { value: kept, ...(unknown && { problem: "values that are not options were dropped" }) };
  }
  const { from, to } = value;
  if ((from !== undefined && !isDate(from)) || (to !== undefined && !isDate(to))) {
    return { problem: "expected dates as YYYY-MM-DD" };
  }
  if (from !== undefined && to !== undefined && from > to) {
    return { problem: "`from` is after `to`" };
  }
  return { value };
}

/** The value the filter can use, and everything that was wrong with the input. */
export function check(
  filter: CheckedFilter,
  raw: unknown,
): { value?: FilterValue; problems: string[] } {
  const shaped = shape(filter.type, raw);
  const checked: { value?: FilterValue; problem?: string } =
    shaped.value === undefined ? {} : usable(filter, shaped.value);
  const problems = [shaped.problem, checked.problem].filter((p) => p !== undefined);
  return { value: checked.value, problems };
}

/** Values of the document's filters that survive the check, with one warning per affected id. */
export function checkFilterState(
  filters: Filters,
  input: unknown,
): { values: FilterState; diagnostics: FilterStateDiagnostic[] } {
  const values: FilterState = {};
  const diagnostics: FilterStateDiagnostic[] = [];
  for (const [id, raw] of entries(input)) {
    if (raw === undefined) continue;
    const filter = filters.find((f) => f.id === id);
    if (!filter) {
      diagnostics.push(
        warning("filter_state_unknown", id, `The document has no filter "${id}"; value ignored.`),
      );
      continue;
    }
    const { value, problems } = check(filter, raw);
    if (problems.length > 0) {
      const message = `Filter "${id}": ${problems.join("; ")}.`;
      diagnostics.push(warning("filter_state_invalid", id, message));
    }
    if (value !== undefined) define(values, id, value);
  }
  return { values, diagnostics };
}
