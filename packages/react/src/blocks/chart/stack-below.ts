// What lies below a segment of a stack: for the click box of a thin bar and for the place of a value label.
import type { PlannedSeries } from "./plan.ts";

/** What the segments stacked before one come to, added up in order as Recharts does, and how far that went. */
export interface Below {
  sum: number;
  low: number;
  high: number;
}

const NOTHING: Below = { sum: 0, low: 0, high: 0 };

/**
 * What lies below the segment of a series in a row: the drawn series before it in its stack. The series of a stack
 * share one list, and a row is added up once for all of them.
 */
export function belowOf(
  series: readonly Pick<PlannedSeries, "field" | "index" | "hidden" | "stackId">[],
): (row: Readonly<Record<string, unknown>>, index: number) => Below {
  const stacks = new Map<string, { fields: string[]; rows: Map<object, Below[]> }>();
  const placeOf = new Map<number, { stack: string; at: number }>();
  for (const s of series) {
    if (s.hidden || s.stackId === undefined) continue;
    const stack = stacks.get(s.stackId) ?? { fields: [], rows: new Map<object, Below[]>() };
    stacks.set(s.stackId, stack);
    placeOf.set(s.index, { stack: s.stackId, at: stack.fields.length });
    stack.fields.push(s.field);
  }
  return (row, index) => {
    const place = placeOf.get(index);
    if (place === undefined) return NOTHING;
    const { fields, rows } = stacks.get(place.stack)!;
    let below = rows.get(row);
    if (below === undefined) {
      let next = NOTHING;
      below = fields.map((field) => {
        const before = next;
        const sum = before.sum + (Number(row[field]) || 0);
        next = { sum, low: Math.min(before.low, sum), high: Math.max(before.high, sum) };
        return before;
      });
      rows.set(row, below);
    }
    return below[place.at]!;
  };
}
