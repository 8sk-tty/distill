// Which value labels of one series are written when they do not all fit (docs/design/v1/m8.md 3.9): every k-th
// point that has a value, from the first of them, with the smallest k that leaves 4px between the boxes. Every box is
// as wide as the series' widest text, so which values are left out never goes by how large they are. What is left is
// then set against the other texts of the chart (label-placement.ts).

/** The least room between two texts side by side. */
export const LABEL_GAP = 4;

/**
 * Where a text's anchor goes so that it stays between `left` and `right`, the plot's sides; a text wider than the plot
 * stays inside the chart (`width`). `before` is the part of the text that lies before the anchor.
 */
export function keptInside(
  x: number,
  size: number,
  before: number,
  left: number,
  right: number,
  width: number,
): number {
  const [from, to] = size <= right - left ? [left, right] : [0, width];
  return Math.max(from + before, Math.min(x, to - size + before));
}

/**
 * k for the centred labels whose places are `centres`, one per point that has a value, in axis order.
 * `size` is the width of the series' widest text.
 */
export function labelStep(
  centres: readonly number[],
  size: number,
  left: number,
  right: number,
  width: number,
): number {
  const at = centres.map((x) => keptInside(x, size, size / 2, left, right, width));
  for (let k = 1; k < at.length; k++) {
    let fits = true;
    for (let i = k; fits && i < at.length; i += k) fits = at[i]! - at[i - k]! - size >= LABEL_GAP;
    if (fits) return k;
  }
  return Math.max(1, at.length);
}
