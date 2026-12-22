// The pure chart geometry every adapter shares (m4.md 3.9), so two adapters cannot draw the same rows differently:
// where each waterfall bar starts and ends, and the radius of a scatter bubble. No React, no chart library.

export interface WaterfallStep {
  /** The bar runs from `start` to `end` (either may be the larger one, and it may cross 0). */
  start: number;
  end: number;
  kind: "increase" | "decrease" | "total";
}

/**
 * One step per row: an increment moves the running total, a `totalFlag` row runs from 0 to its own value, which the
 * running total then continues from. A row without a finite number has no step (no bar) and changes nothing.
 */
export function waterfallSteps(
  values: readonly (number | null)[],
  totals: readonly boolean[] = [],
): (WaterfallStep | undefined)[] {
  let running = 0;
  return values.map((value, i) => {
    if (value === null || !Number.isFinite(value)) return undefined;
    const total = totals[i] === true;
    const start = total ? 0 : running;
    running = total ? value : running + value;
    return { start, end: running, kind: total ? "total" : value < 0 ? "decrease" : "increase" };
  });
}

const MIN_RADIUS = 4;
const MAX_RADIUS = 16;
const sqrtOf = (v: number) => Math.sqrt(Math.max(0, v));

/**
 * The radius (px) of a bubble of `size` among loaded sizes `min`..`max`, by the ratio of square roots. A size below 0
 * counts as 0; all sizes equal gives the middle radius; no number gives no radius.
 */
export function bubbleRadius(size: number | null, min: number, max: number): number | undefined {
  if (size === null || !Number.isFinite(size)) return undefined;
  const span = sqrtOf(max) - sqrtOf(min);
  if (!(span > 0)) return (MIN_RADIUS + MAX_RADIUS) / 2;
  const t = Math.min(1, Math.max(0, (sqrtOf(size) - sqrtOf(min)) / span));
  return MIN_RADIUS + (MAX_RADIUS - MIN_RADIUS) * t;
}
