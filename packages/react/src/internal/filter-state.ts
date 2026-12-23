/**
 * The renderer's side of the filter state rules of ADR 0002 D-5 (「状態の決め方」): where the values
 * are held. The checks themselves (「resolver に渡す前の検査」) are shared with `getInitialQueries`
 * and live in the schema package; they are re-exported here.
 */
import {
  check,
  checkFilterState,
  comparable,
  define,
  emptyValue,
  entries,
  isEmpty,
  plain,
  type CheckedFilter,
} from "@8sk-tty/distill-schema/internal";
import type { DistillState, FilterState, FilterValue, RendererDiagnostic } from "../types.ts";

export {
  check,
  checkFilterState,
  choiceNumber,
  comparable,
  emptyValue,
  isEmpty,
  SEARCH_MAX_CODE_POINTS,
  UNSAFE_TEXT,
  type CheckedFilter,
} from "@8sk-tty/distill-schema/internal";

type Filters = readonly CheckedFilter[];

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
