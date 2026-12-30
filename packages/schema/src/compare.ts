// Comparison of cells, shared by the conditional formats of a table, the `transform` of a block and
// the sort of an inline dataset (m3.md 3.11, 3.14). Pure and React-free, so the parser (which decides
// what a document may say) and the renderer (which runs it) cannot disagree.
//
// The rule "which op fits which column type, with which value" lives in `opValueProblem`. The parser
// reports a misfit as `transform_invalid` / `conditional_format_invalid`; `matchOp` never matches one.
//
//   - A cell is "missing" when it is null, absent, or does not match its column type
//     (`isCellValueValid` is the judge). A missing cell matches nothing, except `eq null`.
//   - string:   eq, ne, in, contains. `contains` ignores case with `toLowerCase` (no locale rule)
//               and looks for at most `CONTAINS_MAX` characters.
//   - number:   eq, ne, in, gt, gte, lt, lte, between (numeric).
//   - boolean:  eq, ne. The value is a boolean, or the strings "true" / "false" (a conditional format
//               can only hold a string or a number).
//   - date / datetime: eq, ne, in, gt, gte, lt, lte, compared as instants (`Date.parse`), so
//               "09:00+09:00" is before "01:00Z" of the same day, and a date alone is UTC midnight
//               (m3.md 3.11 says the same; it does not compare the ISO strings).
//   - `eq null` / `ne null` (on every type) ask whether the cell is missing.
//
// Sorting (`sortRows`) is the table's own comparator, ported from the react package: missing cells go
// LAST in both directions, strings use `Intl.Collator`, and the sort is stable by construction.
import { isCellValueValid, type Column, type ColumnType, type Row } from "./dataset.ts";
import { isLongerThan } from "./limits.ts";
import { remember } from "./small-cache.ts";
import type { SortSpec } from "./sort.ts";

export type CompareOp = "eq" | "ne" | "in" | "gt" | "gte" | "lt" | "lte" | "contains" | "between";

/** The most values an `in` condition may list (m3.md 3.14). */
export const IN_MAX = 100;

/**
 * The longest text (in characters) a `contains` condition may look for. Every row is searched, and
 * the time of one search grows with the length of the text it looks for.
 */
export const CONTAINS_MAX = 200;

const OPS_BY_TYPE: Record<ColumnType, readonly CompareOp[]> = {
  string: ["eq", "ne", "in", "contains"],
  number: ["eq", "ne", "in", "gt", "gte", "lt", "lte", "between"],
  boolean: ["eq", "ne"],
  date: ["eq", "ne", "in", "gt", "gte", "lt", "lte"],
  datetime: ["eq", "ne", "in", "gt", "gte", "lt", "lte"],
};

function scalarProblem(type: ColumnType, value: unknown): string | undefined {
  if (type === "boolean") {
    return typeof value === "boolean" || value === "true" || value === "false"
      ? undefined
      : `the value ${JSON.stringify(value)} is not a boolean (use true, false, "true" or "false")`;
  }
  return typeof value !== "object" && value !== null && isCellValueValid(type, value)
    ? undefined
    : `the value ${JSON.stringify(value)} does not fit a ${type} column`;
}

/**
 * Why `op` with `value` cannot be applied to a column of `type`, or undefined when it can.
 * This is the one rule behind `transform_invalid` and `conditional_format_invalid`.
 */
export function opValueProblem(
  op: CompareOp,
  type: ColumnType,
  value: unknown,
): string | undefined {
  if (!OPS_BY_TYPE[type].includes(op)) return `"${op}" cannot be applied to a ${type} column`;
  if (value === null)
    return op === "eq" || op === "ne" ? undefined : `"${op}" needs a value, not null`;
  if (op === "between") {
    if (!Array.isArray(value) || value.length !== 2)
      return `"between" needs a [low, high] pair of numbers`;
    const [low, high] = value as unknown[];
    if (!Number.isFinite(low) || !Number.isFinite(high))
      return `"between" needs a [low, high] pair of numbers`;
    return (low as number) <= (high as number)
      ? undefined
      : `"between" needs low <= high (got [${String(low)}, ${String(high)}])`;
  }
  if (op === "in") {
    if (!Array.isArray(value)) return `"in" needs a list of values`;
    if (value.length < 1 || value.length > IN_MAX)
      return `"in" needs 1 to ${IN_MAX} values (got ${value.length})`;
    for (const v of value) {
      const problem = scalarProblem(type, v);
      if (problem) return problem;
    }
    return undefined;
  }
  if (Array.isArray(value)) return `"${op}" needs a single value, not a list`;
  if (op === "contains") {
    if (typeof value !== "string") return `"contains" needs a string`;
    return isLongerThan(value, CONTAINS_MAX)
      ? `"contains" needs at most ${CONTAINS_MAX} characters`
      : undefined;
  }
  return scalarProblem(type, value);
}

type Key = number | string;

/** The comparable form of a cell value of `type`. Booleans are 0 / 1; dates and datetimes are instants. */
function keyOfValue(type: ColumnType, value: unknown): Key {
  switch (type) {
    case "string":
    case "number":
      return value as Key;
    case "boolean":
      return value === true || value === "true" ? 1 : 0;
    case "date":
    case "datetime":
      return Date.parse(value as string);
  }
}

function isMissing(type: ColumnType, cell: unknown): boolean {
  return cell === null || cell === undefined || !isCellValueValid(type, cell);
}

/** A matcher for one condition, so a long dataset parses the condition's value once. */
export function makeMatcher(
  op: CompareOp,
  type: ColumnType,
  value: unknown,
): (cell: unknown) => boolean {
  if (opValueProblem(op, type, value) !== undefined) return () => false;
  if (value === null) {
    return op === "eq" ? (cell) => isMissing(type, cell) : (cell) => !isMissing(type, cell);
  }
  const accept = (test: (cell: Key) => boolean) => (cell: unknown) =>
    !isMissing(type, cell) && test(keyOfValue(type, cell));
  switch (op) {
    case "between": {
      const [low, high] = value as [number, number];
      return accept((k) => (k as number) >= low && (k as number) <= high);
    }
    case "in": {
      const keys = new Set((value as unknown[]).map((v) => keyOfValue(type, v)));
      return accept((k) => keys.has(k));
    }
    case "contains": {
      const needle = (value as string).toLowerCase();
      return accept((k) => (k as string).toLowerCase().includes(needle));
    }
    default: {
      const target = keyOfValue(type, value);
      switch (op) {
        case "eq":
          return accept((k) => k === target);
        case "ne":
          return accept((k) => k !== target);
        case "gt":
          return accept((k) => k > target);
        case "gte":
          return accept((k) => k >= target);
        case "lt":
          return accept((k) => k < target);
        case "lte":
          return accept((k) => k <= target);
        default:
          return () => false;
      }
    }
  }
}

/**
 * Whether `cell` (of a column of `type`) satisfies `op value`. A condition that does not fit the
 * column (`opValueProblem`) matches nothing; this never throws.
 * @internal
 */
export function matchOp(op: CompareOp, type: ColumnType, cell: unknown, value: unknown): boolean {
  return makeMatcher(op, type, value)(cell);
}

// ---------------------------------------------------------------------------------------------
// Sorting (ported from packages/react/src/data/compare.ts so the screen and a transform agree).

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
  const kept = collators.get(key);
  if (kept) return kept;
  let collator: Intl.Collator;
  try {
    collator = new Intl.Collator(key);
  } catch {
    // Not kept under the refused name: there is no end to those.
    return collatorFor(DEFAULT_SORT_LOCALE);
  }
  return remember(collators, key, collator);
}

type SortKeyValue = number | string | undefined;

/** A value that does not fit its column: a symbol, which no cell text can equal. */
const MISMATCH = Symbol("mismatch");

function sortKeyOf(type: ColumnType, value: unknown): SortKeyValue | typeof MISMATCH {
  if (value === null || value === undefined) return undefined;
  if (!isCellValueValid(type, value)) return MISMATCH;
  return keyOfValue(type, value);
}

interface Spec {
  index: number;
  type: ColumnType;
  key: string;
  dir: 1 | -1;
}

/**
 * Sorts `rows` by `sort`, in order (the next key only breaks ties of the previous one). A sort field
 * that is not a column is ignored. The input array is never mutated.
 */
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
      const k = sortKeyOf(spec.type, (rows[i] as Row)[spec.key]);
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
