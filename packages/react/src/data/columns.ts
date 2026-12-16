// The dataset's own columns behind a state whose `columns` a transform's `pick` has narrowed (D1).
// `InlineDatasetState.columns` / `PrintDatasetState.columns` are what the block shows by default; a
// table still needs every column of the dataset for the things `pick` does not hide from it: the group
// column, conditional formats, row detail, subtotals. The state types are public and frozen, so the store
// registers the full list here, keyed by the state object (the store memoizes states, so the object is
// stable), and the table asks for it. A state nobody registered (a ref dataset, a custom provider, no
// transform) has no entry: its `columns` are the dataset's own.
import type { Column, DatasetState } from "../types.ts";

const full = new WeakMap<object, readonly Column[]>();

/** Called by the store for a state whose `columns` differ from the dataset's. */
export function registerAllColumns(state: DatasetState, columns: readonly Column[]): void {
  full.set(state, columns);
}

/** Every column of the dataset behind `state` (`state.columns` when `pick` narrowed nothing). */
export function allColumnsOf(state: DatasetState | undefined): readonly Column[] {
  if (state === undefined) return [];
  return full.get(state) ?? state.columns;
}
