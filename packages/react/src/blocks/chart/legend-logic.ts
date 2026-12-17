// Pure rules of the chart legend's toggle state (m3.md 3.10). The state is the list of switched-off names
// (`hiddenSeries[blockId]`): series fields, or category values as strings for pie / donut (a repeated category carries a "#<row index>" suffix, see pie-logic).

/** The list after one entry is clicked: a hidden name is removed, a visible one is added at the end. */
export function toggleHidden(hidden: readonly string[], key: string): string[] {
  return hidden.includes(key) ? hidden.filter((k) => k !== key) : [...hidden, key];
}

/** True when there is something to show and all of it is switched off. Names that are not in `keys` do not count. */
export function isAllHidden(keys: readonly string[], hidden: readonly string[]): boolean {
  return keys.length > 0 && keys.every((k) => hidden.includes(k));
}
