// The `when` conditions of a block (m5.md 3.2), read from filter values that passed the D-5 check.
import type { WhenCondition } from "./blocks/schemas.ts";
import type { FilterValue } from "./filter.ts";
import type { FilterState } from "./query.ts";

/** A search of blanks alone is already dropped by the check, or does not filter. */
function isSet(value: FilterValue | undefined): boolean {
  if (value === undefined) return false;
  if (typeof value === "string") return value !== "";
  if (Array.isArray(value)) return value.length > 0;
  return value.from !== undefined || value.to !== undefined;
}

function holds({ op, value: wanted }: WhenCondition, value: FilterValue | undefined): boolean {
  if (op === "set") return isSet(value);
  if (op === "unset") return !isSet(value);
  const list = wanted === undefined ? [] : Array.isArray(wanted) ? wanted : [wanted];
  if (Array.isArray(value)) return value.some((v) => list.includes(v));
  return typeof value === "string" && value !== "" && list.includes(value);
}

/** Every condition holds. A block without conditions is always shown. */
export function evaluateWhen(
  conditions: readonly WhenCondition[] | undefined,
  values: FilterState,
): boolean {
  return (conditions ?? []).every((c) =>
    holds(c, Object.hasOwn(values, c.filter) ? values[c.filter] : undefined),
  );
}
