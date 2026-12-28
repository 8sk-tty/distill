// The meaning of a `ResolvedFilter` on rows (ADR 0002 D-5): what inline datasets are filtered
// by, and what a ref resolver is expected to do with the same conditions.
import { isCellValueValid, type Column, type ColumnType, type Row } from "@8sk-tty/distill-schema";
import type { ResolvedCondition, ResolvedFilter } from "../types.ts";

/** Whether a cell that is present and valid for its column passes. */
type Test = (cell: unknown) => boolean;

/** The work that does not depend on the row is done here, once. */
function testOf(type: ColumnType, condition: ResolvedCondition): Test {
  switch (condition.op) {
    case "eq": {
      const { value } = condition;
      return (cell) => cell === value;
    }
    case "in": {
      const wanted = new Set<unknown>(condition.value);
      return (cell) => wanted.has(cell);
    }
    case "contains": {
      const needle = condition.value.toLowerCase();
      return (cell) => typeof cell === "string" && cell.toLowerCase().includes(needle);
    }
    case "range": {
      const { gte, lt } = condition.value;
      if (type === "date") {
        return (cell) => {
          const day = cell as string; // YYYY-MM-DD sorts as text
          return (gte === undefined || day >= gte) && (lt === undefined || day < lt);
        };
      }
      if (type !== "datetime") return () => false;
      const from = gte === undefined ? undefined : Date.parse(gte);
      const to = lt === undefined ? undefined : Date.parse(lt);
      return (cell) => {
        const at = Date.parse(cell as string);
        return (from === undefined || at >= from) && (to === undefined || at < to);
      };
    }
    default:
      return () => false;
  }
}

function sameCondition(a: ResolvedCondition, b: ResolvedCondition): boolean {
  if (a.op !== b.op) return false;
  if (a.op === "range") {
    const value = b.value as typeof a.value;
    return a.value.gte === value.gte && a.value.lt === value.lt;
  }
  if (a.op === "in") {
    const values = b.value as typeof a.value;
    return a.value.length === values.length && a.value.every((v, i) => v === values[i]);
  }
  return a.value === b.value;
}

/** The conditions of one filter on one column. */
interface FieldTests {
  field: string;
  type: ColumnType;
  tests: Test[];
}

/**
 * A filter's conditions by column, repeats left out: a document may bind one column many times, and
 * the work per row then stays within the number of columns.
 */
function compile(filter: ResolvedFilter, types: ReadonlyMap<string, ColumnType>): FieldTests[] {
  const byField = new Map<string, { conditions: ResolvedCondition[]; compiled: FieldTests }>();
  for (const condition of filter.conditions) {
    const { field } = condition;
    const type = types.get(field);
    if (type === undefined) continue;
    let entry = byField.get(field);
    if (!entry) {
      entry = { conditions: [], compiled: { field, type, tests: [] } };
      byField.set(field, entry);
    }
    if (entry.conditions.some((seen) => sameCondition(seen, condition))) continue;
    entry.conditions.push(condition);
    entry.compiled.tests.push(testOf(type, condition));
  }
  return [...byField.values()].map((entry) => entry.compiled);
}

/**
 * Rows that pass every filter, a filter being passed by any of its conditions. A missing cell or
 * one that does not match its column type passes none. No filters: `rows` itself.
 */
export function filterRows(
  rows: Row[],
  columns: readonly Column[],
  filters: readonly ResolvedFilter[],
): Row[] {
  if (filters.length === 0) return rows;
  const types = new Map(columns.map((c) => [c.key, c.type]));
  const compiled = filters.map((filter) => compile(filter, types));
  return rows.filter((row) =>
    compiled.every((fields) =>
      fields.some(({ field, type, tests }) => {
        if (!Object.hasOwn(row, field)) return false;
        const cell = row[field];
        if (cell === null || cell === undefined || !isCellValueValid(type, cell)) return false;
        return tests.some((test) => test(cell));
      }),
    ),
  );
}
