// Which value labels a plot has drawn, for the annotations: a note is raised over its mark's label only where that
// label is written (docs/design/v1/m8.md 3.9). The labels are thinned out inside the chart, so the labels tell.
// Recharts takes a series' labels back while the series animates: the answer about it stays what it was meanwhile,
// so a note does not move and then move back.

export interface DrawnLabels {
  /** A label of `field` at the category place `place` is drawn; the returned function takes it back. */
  add(field: string, place: number): () => void;
  subscribe(listener: () => void): () => void;
  /**
   * Whether a label of one of `fields` sits at `place`. A series that draws none goes by what it drew last, and one
   * that has drawn none yet counts as labelled, so a note does not move twice on the first drawing either.
   */
  has(place: number, fields: readonly string[]): boolean;
}

export function createDrawnLabels(): DrawnLabels {
  /** How many labels each series has at each place. */
  const drawn = new Map<string, Map<number, number>>();
  /** The places of a series as they were before it last lost a label: what counts while it has none. */
  const last = new Map<string, ReadonlySet<number>>();
  /** The series whose places are kept for the commit under way: it takes its labels back one by one. */
  const losing = new Set<string>();
  const listeners = new Set<() => void>();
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
      count(field, place, 1);
      return () => {
        if (!losing.has(field)) {
          last.set(field, new Set(drawn.get(field)!.keys()));
          losing.add(field);
          queueMicrotask(() => losing.delete(field));
        }
        count(field, place, -1);
      };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    has(place, fields) {
      return fields.some((field) => {
        const now = drawn.get(field);
        const places = now?.size ? now : last.get(field);
        return places?.has(place) ?? true;
      });
    },
  };
}
