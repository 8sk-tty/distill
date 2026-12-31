// How long the measuring of the slides may wait. Read on the first load: the clock runs while the deck itself is read.

/** `at`: when the last wait must end. `end`: when the renderer gives up. Both on the clock of `performance.now()`. */
export interface Deadline {
  readonly at: number;
  readonly end: number;
}

/** The part of the ready timeout kept back for planning and drawing after the last wait. */
const MARGIN = 0.1;

/** The deadline of a ready timeout that starts now. */
export function deadlineFor(timeout: number): Deadline {
  const now = performance.now();
  return { at: now + timeout * (1 - MARGIN), end: now + timeout };
}
