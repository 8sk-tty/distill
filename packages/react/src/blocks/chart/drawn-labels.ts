// Which value labels a plot has drawn, for the annotations: a note is raised over its mark's label only where that
// label is written (docs/design/v1/m8.md 3.9). The labels are thinned out inside the chart, so the labels tell.

export interface DrawnLabels {
  /** A label of `field` at the category place `place` is drawn; the returned function takes it back. */
  add(field: string, place: number): () => void;
  subscribe(listener: () => void): () => void;
  /**
   * Whether a label sits at `place`: of `field`, or of any series. Until a label has been drawn (Recharts draws none
   * while the series animate) the answer is yes, so a note does not move twice.
   */
  has(place: number, field?: string): boolean;
}

export function createDrawnLabels(): DrawnLabels {
  const drawn = new Map<string, Map<number, number>>();
  const listeners = new Set<() => void>();
  let any = false;
  const count = (field: string, place: number, by: number) => {
    const places = drawn.get(field) ?? new Map<number, number>();
    drawn.set(field, places);
    const n = (places.get(place) ?? 0) + by;
    if (n > 0) places.set(place, n);
    else places.delete(place);
    for (const listener of listeners) listener();
  };
  return {
    add(field, place) {
      any = true;
      count(field, place, 1);
      return () => count(field, place, -1);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    has(place, field) {
      if (!any) return true;
      if (field !== undefined) return drawn.get(field)?.has(place) ?? false;
      return [...drawn.values()].some((places) => places.has(place));
    },
  };
}
