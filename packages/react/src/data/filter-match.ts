// The meaning of a `ResolvedFilter` on rows (ADR 0002 D-5): what inline datasets are filtered
// by, and what a ref resolver is expected to do with the same conditions.
import { isCellValueValid, type Column, type ColumnType, type Row } from "@8sk-tty/distill-schema";
import type { ResolvedCondition, ResolvedFilter } from "../types.ts";

/** `cell` is present and valid for `type`. */
function matches(cell: unknown, type: ColumnType, condition: ResolvedCondition): boolean {
  switch (condition.op) {
    case "eq":
      return cell === condition.value;
    case "in":
      return condition.value.includes(cell as string | number);
    case "contains":
      return typeof cell === "string" && cell.toLowerCase().includes(condition.value.toLowerCase());
    case "range": {
      const { gte, lt } = condition.value;
      if (type === "date") {
        const day = cell as string; // YYYY-MM-DD sorts as text
        return (gte === undefined || day >= gte) && (lt === undefined || day < lt);
      }
      if (type !== "datetime") return false;
      const at = Date.parse(cell as string);
      return (
        (gte === undefined || at >= Date.parse(gte)) && (lt === undefined || at < Date.parse(lt))
      );
    }
    default:
      return false;
  }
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
  return rows.filter((row) =>
    filters.every((filter) =>
      filter.conditions.some((condition) => {
        const type = types.get(condition.field);
        if (type === undefined || !Object.hasOwn(row, condition.field)) return false;
        const cell = row[condition.field];
        if (cell === null || cell === undefined || !isCellValueValid(type, cell)) return false;
        return matches(cell, type, condition);
      }),
    ),
  );
}
