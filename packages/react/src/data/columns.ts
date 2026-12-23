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

// A cursor dataset often has no `total`: the rows read so far are all there is to count. The public
// state types are frozen and carry only a number, so the store marks such a state here (the same
// channel as `allColumns` above) and the print table reads the mark.
const unknownOmitted = new WeakSet<object>();

/** A print state whose `omitted` is "there are more rows" (>= 1), not a count: the total is unknown. */
export function registerOmittedUnknown(state: DatasetState): void {
  unknownOmitted.add(state);
}

/** Whether `state.omitted` is a lower bound only (show the no-count text, never the number). */
export function omittedUnknownOf(state: DatasetState | undefined): boolean {
  return state !== undefined && unknownOmitted.has(state);
}

// What the last `retry()` of a ref table restarted. The table announces "loading" after a press until
// those pages are settled, and it must judge that from the pages, not from the DOM: a virtualised row
// that scrolled away is no longer on the page, but its page may still be loading. The probe reads the
// store live (the state object is memoized, the pages are not), keyed by the screen state like the
// channels above.
export type RetryOutcome = "waiting" | "failed" | "done";

const retryProbes = new WeakMap<object, () => RetryOutcome>();

/** Called by the store for the screen state of a ref dataset. */
export function registerRetryProbe(state: DatasetState, probe: () => RetryOutcome): void {
  retryProbes.set(state, probe);
}

/**
 * The pages the last retry restarted: "waiting" while one is loading, "failed" when none is loading and
 * one failed again, "done" otherwise (nothing restarted counts as done). undefined for a state with no
 * retry behind it.
 */
export function retryOutcomeOf(state: DatasetState | undefined): RetryOutcome | undefined {
  return state === undefined ? undefined : retryProbes.get(state)?.();
}

// A `complete` table on screen reads in the print shape. For a `url` dataset the state carries its
// own `retry` (`PrintDatasetState.retry`); for a ref dataset it has none, and the slide table gets it
// from here, for an error state only.
const fullRetries = new WeakMap<object, () => void>();

/** Called by the store for the error state of a "full" consumer of a ref dataset. */
export function registerFullRetry(state: DatasetState, retry: () => void): void {
  fullRetries.set(state, retry);
}

export function fullRetryOf(state: DatasetState): (() => void) | undefined {
  return (state.kind === "print" ? state.retry : undefined) ?? fullRetries.get(state);
}
