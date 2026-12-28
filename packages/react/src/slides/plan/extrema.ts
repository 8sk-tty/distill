/**
 * `Math.max` / `Math.min` over a list of any length. A list spread into the arguments of one call has a
 * ceiling the engine sets, and the lengths here follow the document.
 */
export function highest(values: Iterable<number>, floor = Number.NEGATIVE_INFINITY): number {
  let result = floor;
  for (const value of values) result = Math.max(result, value);
  return result;
}

export function lowest(values: Iterable<number>, ceiling = Number.POSITIVE_INFINITY): number {
  let result = ceiling;
  for (const value of values) result = Math.min(result, value);
  return result;
}
