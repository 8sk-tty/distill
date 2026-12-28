// Sorting of inline datasets (T1.4). Pure and React-free.
//
// Comparator, per sort key (in order; the next key only breaks ties of the previous one):
//   - A cell is "missing" when it is null, absent, or does not match its column type
//     (`isCellValueValid` from the schema package is the judge; mismatches are reported).
//     Missing cells go LAST in both directions: `desc` does not move them to the front.
//   - string:   Intl.Collator(locale).compare (locale given, else "en-US" so the result does not
//               depend on the machine that renders it).
//   - number:   numeric.
//   - boolean:  false before true.
//   - date:     by value (ISO calendar day, compared as UTC midnight).
//   - datetime: by instant (`Date.parse`), so "09:00+09:00" sorts before "01:00Z" of the same day.
//   - Remaining ties keep the original row order (the sort is stable by construction: the
//     original index is the last tie-breaker, independent of the engine).
// A sort field that is not a column is ignored. The input array is never mutated.
import { isCellValueValid, type Column, type Row } from "@8sk-tty/distill-schema";
import type { SortSpec } from "../types.ts";

export interface SortOptions {
  locale?: string | undefined;
}

export interface SortResult {
  rows: readonly Row[];
  /** Indexes (into `columns`) of sort columns with at least one cell that does not match its type. */
  mismatchColumns: number[];
}

export const DEFAULT_SORT_LOCALE = "en-US";

const collators = new Map<string, Intl.Collator>();

export function collatorFor(locale: string | undefined): Intl.Collator {
  const key = locale ?? DEFAULT_SORT_LOCALE;
  let collator = collators.get(key);
  if (!collator) {
    try {
      collator = new Intl.Collator(key);
    } catch {
      collator = collatorFor(DEFAULT_SORT_LOCALE);
    }
    collators.set(key, collator);
  }
  return collator;
}

type SortKeyValue = number | string | undefined;

/** The row's own cell: a column key can name a property that every object has. */
const cellOf = (row: Row, key: string) => (Object.hasOwn(row, key) ? row[key] : undefined);

/** Marks a cell that does not match its column type; no cell can hold it. */
const MISMATCH = Symbol("mismatch");

function keyOf(type: Column["type"], value: unknown): SortKeyValue | typeof MISMATCH {
  if (value === null || value === undefined) return undefined;
  if (!isCellValueValid(type, value)) return MISMATCH;
  switch (type) {
    case "string":
      return value as string;
    case "number":
      return value as number;
    case "boolean":
      return value ? 1 : 0;
    case "date":
    case "datetime":
      return Date.parse(value as string);
  }
}

interface Spec {
  index: number;
  type: Column["type"];
  key: string;
  dir: 1 | -1;
}

export function sortRows(
  rows: readonly Row[],
  columns: readonly Column[],
  sort: readonly SortSpec[],
  options: SortOptions = {},
): SortResult {
  const specs: Spec[] = [];
  for (const s of sort) {
    const index = columns.findIndex((c) => c.key === s.field);
    const column = columns[index];
    if (column)
      specs.push({ index, type: column.type, key: column.key, dir: s.dir === "desc" ? -1 : 1 });
  }
  if (specs.length === 0) return { rows, mismatchColumns: [] };
  const collator = collatorFor(options.locale);
  const mismatch = new Set<number>();
  const keys: SortKeyValue[][] = specs.map((spec) => {
    // oxlint-disable-next-line unicorn/no-new-array -- preallocated for the sort hot path and fully assigned by the loop below
    const out = new Array<SortKeyValue>(rows.length);
    for (let i = 0; i < rows.length; i++) {
      const k = keyOf(spec.type, cellOf(rows[i] as Row, spec.key));
      if (k === MISMATCH) {
        mismatch.add(spec.index);
        out[i] = undefined;
      } else out[i] = k;
    }
    return out;
  });
  const order = Array.from({ length: rows.length }, (_, i) => i);
  order.sort((a, b) => {
    for (let s = 0; s < specs.length; s++) {
      const column = keys[s] as SortKeyValue[];
      const ka = column[a];
      const kb = column[b];
      if (ka === undefined) {
        if (kb === undefined) continue;
        return 1;
      }
      if (kb === undefined) return -1;
      if (ka === kb) continue;
      const cmp =
        typeof ka === "string"
          ? collator.compare(ka, kb as string)
          : (ka as number) - (kb as number);
      if (cmp !== 0) return cmp * (specs[s] as Spec).dir;
    }
    return a - b;
  });
  return {
    rows: order.map((i) => rows[i] as Row),
    mismatchColumns: [...mismatch].sort((x, y) => x - y),
  };
}

/**
 * Indexes of columns (not in `skip`) that have a cell not matching its type, scanning `rows`.
 * Null and absent keys are valid missing values (ADR 0002 "行の扱い"). Stops scanning a column
 * at its first mismatch.
 */
export function findMismatchColumns(
  rows: readonly Row[],
  columns: readonly Column[],
  skip?: ReadonlySet<number>,
): number[] {
  const pending = new Set<number>();
  columns.forEach((_, i) => {
    if (!skip?.has(i)) pending.add(i);
  });
  const found: number[] = [];
  for (const row of rows) {
    if (pending.size === 0) break;
    for (const i of pending) {
      const column = columns[i] as Column;
      const value = cellOf(row, column.key);
      if (value === undefined) continue;
      if (!isCellValueValid(column.type, value)) {
        found.push(i);
        pending.delete(i);
      }
    }
  }
  return found.sort((x, y) => x - y);
}
