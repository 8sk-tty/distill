/**
 * The smallest and largest of a list, of any length: `Math.min(...values)` throws for a list of more than some 120,000
 * values. An empty list gives `Infinity` and `-Infinity`, as those do.
 */
export function extentOf(values: Iterable<number>): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  for (const value of values) {
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  return { min, max };
}
