// Which points of a line carry their marker (docs/design/v1/m7.md 3.1). On a dense line the markers would merge
// into a band that hides both the shape and the dash, so only every Nth point gets one.

/** A series of more points than this is thinned: it then shows about half of it to all of it. */
const MOST = 20;

const drawn = (value: unknown): boolean => value !== null && value !== undefined;

/**
 * The row indexes of `values` (one per row) that carry a marker: all of them up to `MOST` values, else every Nth
 * value. A value between two gaps is always one of them: without its marker nothing of it would be drawn.
 */
export function markerRows(values: readonly unknown[]): ReadonlySet<number> {
  const step = Math.ceil(values.filter(drawn).length / MOST);
  const rows = new Set<number>();
  let nth = 0;
  values.forEach((value, i) => {
    if (!drawn(value)) return;
    if (nth++ % step === 0 || (!drawn(values[i - 1]) && !drawn(values[i + 1]))) rows.add(i);
  });
  return rows;
}
