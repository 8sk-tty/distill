/**
 * Filter state rules of ADR 0002 D-5 (「状態の決め方」 and 「resolver に渡す前の検査」). No React
 * here; the renderer decides when they run. Everything the host passes in is untrusted: it is copied to plain values and nothing
 * throws. Keys are always written with `Object.defineProperty`, so an id like `__proto__` stays
 * an ordinary key.
 *
 * Checked: the id exists, the value has the shape of the filter's type, and the value itself is
 * usable (one of the choices, a real date range, a short plain search text).
 */
import { type Filter, isCellValueValid } from "@8sk-tty/distill-schema";
import { stableStringify } from "../renderer/state.ts";
import type { DistillState, FilterState, FilterValue, RendererDiagnostic } from "../types.ts";

/**
 * A filter as the checks need it: `options` already holds the choices of a select / multi_select
 * (see `filtersWithOptions`), and `numeric` says they are compared as numbers.
 */
export type CheckedFilter = Filter & { numeric?: boolean };

type Filters = readonly CheckedFilter[];

export const SEARCH_MAX_CODE_POINTS = 200;
/** Control characters (C0, DEL, C1) and surrogates without their other half. */
export const UNSAFE_TEXT =
  // oxlint-disable-next-line no-control-regex
  /[\u0000-\u001f\u007f-\u009f]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
/** The number grammar of JSON: what a choice must look like on a number column. */
const JSON_NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/;

/** A symbol, so an unreadable value never passes for a string. */
const UNREADABLE = Symbol("unreadable");

function define(target: object, key: string, value: unknown): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

/** A plain copy of an untrusted value. Filter values are at most one level deep. */
function plain(value: unknown, depth = 0): unknown {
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
function entries(input: unknown): [string, unknown][] {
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
function comparable(value: unknown): string {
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
): RendererDiagnostic {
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
function check(filter: CheckedFilter, raw: unknown): { value?: FilterValue; problems: string[] } {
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
): { values: FilterState; diagnostics: RendererDiagnostic[] } {
  const values: FilterState = {};
  const diagnostics: RendererDiagnostic[] = [];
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

const own = (values: FilterState, id: string): FilterValue | undefined =>
  Object.hasOwn(values, id) ? values[id] : undefined;

/** `state` with these filters, or with no `filters` key; the same object if there is none to drop. */
export function withFilters<S extends Partial<DistillState>>(
  state: S,
  filters: FilterState | undefined,
): S {
  if (filters !== undefined) return { ...state, filters };
  if (!Object.hasOwn(state, "filters")) return state;
  const rest = { ...state };
  delete rest.filters;
  return rest;
}

/**
 * `state.filters` of a controlled renderer, or `undefined` when the renderer manages the filters.
 * A JS host can pass `null`, which means the same as leaving the key out.
 */
export function controlledFilters(state: DistillState | undefined): FilterState | undefined {
  return state?.filters ?? undefined;
}

/**
 * The renderer's filter values across renders. `filters` is `undefined` while there is no
 * readable document; `controlled` is `state.filters` of a controlled renderer.
 */
export interface FilterHolder {
  /**
   * Call after every commit, never during render: a discarded render must not change the held
   * values. The first call with a readable document is the mount. Without `controlled`, each
   * filter id takes `defaultState.filters` > `filter.defaultValue` when it enters a readable
   * document, and not again while it stays: a cleared filter stays cleared. An id that is
   * missing from a readable document is new again: if the filter comes back it takes its
   * default, and a user's clear is forgotten.
   */
  sync(filters: Filters | undefined, controlled: unknown): void;
  /**
   * What `getState` / `onStateChange` return: filters with a value, plus an empty value for each
   * cleared filter that `defaultState` or `defaultValue` would fill again. `undefined` when the
   * document has no filters. Without `controlled`, reads the held values, with the defaults of
   * the filters that are new to `sync`. Writes nothing.
   */
  report(filters: Filters | undefined, controlled?: unknown): FilterState | undefined;
  /** Returns false when nothing changes (also: unknown id, a value that fails the checks). */
  set(filters: Filters | undefined, id: string, value: FilterValue): boolean;
  /**
   * Warnings of the current input, once per change of the input or the document. Values the
   * renderer holds itself are dropped as they are reported.
   */
  takeDiagnostics(
    filters: Filters | undefined,
    version: number,
    controlled: unknown,
  ): RendererDiagnostic[];
}

export function createFilterHolder(defaultFilters: unknown): FilterHolder {
  const defaults: Record<string, unknown> = {};
  for (const [id, value] of entries(defaultFilters)) define(defaults, id, value);

  /** Unchecked `id → value`; `undefined` before the mount. */
  let held: unknown;
  /** Committed filter ids, which get no default again; `sync` removes those that left. */
  const initialized = new Set<string>();
  let reportedKey: string | undefined;

  /**
   * The held values (before the mount: all of `defaultState.filters`), plus the default of each
   * filter that is not initialized yet. Writes nothing, so a render gets the same answer before
   * its commit as after it.
   */
  function current(filters: Filters): unknown {
    const added = filters.filter((f) => !initialized.has(f.id));
    if (held !== undefined && added.length === 0) return held;
    const values = {};
    const base = held === undefined ? Object.entries(defaults) : entries(held);
    for (const [id, value] of base) define(values, id, value);
    for (const f of added) {
      if (Object.hasOwn(values, f.id)) continue;
      // `defaults` again: `takeDiagnostics` drops the entry of a filter that is not there yet
      const value = Object.hasOwn(defaults, f.id) ? defaults[f.id] : plain(f.defaultValue);
      if (value !== undefined) define(values, f.id, value);
    }
    return values;
  }

  /** Whether a source below the current value would give this filter a value. */
  function hasDefault(filter: CheckedFilter): boolean {
    const sources = [
      Object.hasOwn(defaults, filter.id) ? defaults[filter.id] : undefined,
      filter.defaultValue,
    ];
    return sources.some(
      (raw) => raw !== undefined && !isEmpty(filter.type, check(filter, raw).value),
    );
  }

  return {
    sync(filters, controlled) {
      if (controlled !== undefined) held = controlled;
      else if (filters !== undefined) {
        held = current(filters);
        // An id that left the document is new again. Its held value stays for `takeDiagnostics`
        for (const id of initialized) {
          if (!filters.some((f) => f.id === id)) initialized.delete(id);
        }
      }
      for (const f of filters ?? []) initialized.add(f.id);
    },

    report(filters, controlled) {
      if (filters === undefined || filters.length === 0) return undefined;
      const { values } = checkFilterState(filters, controlled ?? current(filters));
      const out: FilterState = {};
      for (const filter of filters) {
        const value = own(values, filter.id);
        if (value !== undefined && !isEmpty(filter.type, value)) define(out, filter.id, value);
        else if (hasDefault(filter)) define(out, filter.id, emptyValue(filter.type));
      }
      return out;
    },

    set(filters, id, value) {
      const filter = filters?.find((f) => f.id === id);
      if (!filters || !filter) return false;
      const next = check(filter, plain(value)).value;
      if (next === undefined) return false;
      const { values } = checkFilterState(filters, current(filters));
      const previous = own(values, id);
      if (previous === undefined && isEmpty(filter.type, next)) return false;
      if (comparable(previous) === comparable(next)) return false;
      define(values, id, next);
      held = values;
      return true;
    },

    takeDiagnostics(filters, version, controlled) {
      if (filters === undefined) return [];
      const input = controlled ?? held;
      const sorted = entries(input)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([id, value]) => [id, comparable(value)]);
      const key = `${version}|${JSON.stringify(sorted)}`;
      if (key === reportedKey) return [];
      reportedKey = key;
      const { values, diagnostics } = checkFilterState(filters, input);
      if (controlled === undefined && diagnostics.length > 0) held = values;
      return diagnostics;
    },
  };
}
