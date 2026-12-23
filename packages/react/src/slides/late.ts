// Custom blocks that settle after the measuring stage stopped waiting for them. Their early height is
// used at once, the block is watched off screen, and the deck plans again only if it turns out wrong.

/** Heights of custom blocks, kept across plans while nothing a block reads has changed. */
export interface Kept<M = unknown, E = unknown> {
  /** Counts up when everything here is dropped, so that the watchers of the old heights go too. */
  epoch: number;
  messages: M;
  provisionalEdits: E;
  /** The host's slot components: other ones draw the blocks at other heights. */
  slots: unknown;
  /** By request key (block, width and what it reads): read after the block had settled. */
  values: Map<string, number>;
  /** By request key: read too early, and watched until the block settles. */
  provisional: Map<string, number>;
  /**
   * The block behind each request key that was late, until a key of that block settles. No plan waits
   * for a block in here, whatever it reads by then, so one that never settles is waited for once.
   */
  knownLate: Map<string, string>;
}

export function newKept<M, E>(
  epoch: number,
  messages: M,
  provisionalEdits: E,
  knownLate = new Map<string, string>(),
  slots?: unknown,
): Kept<M, E> {
  return {
    epoch,
    messages,
    provisionalEdits,
    slots,
    values: new Map(),
    provisional: new Map(),
    knownLate,
  };
}

/** Takes the settled heights of a batch; true when one differs from what was planned with. */
export function applyLate(kept: Kept, settled: ReadonlyMap<string, number>): boolean {
  let changed = false;
  for (const [key, height] of settled) {
    if (!Object.is(kept.provisional.get(key), height)) changed = true;
    kept.provisional.delete(key);
    kept.values.set(key, height);
    const block = kept.knownLate.get(key);
    for (const [other, its] of kept.knownLate) if (its === block) kept.knownLate.delete(other);
  }
  return changed;
}

/** The blocks a measuring stage gave up on: every report adds to the ones before it. */
export function unsettledLog() {
  const paths = new Set<string>();
  return {
    reset: () => paths.clear(),
    add: (keys: readonly string[]) => {
      for (const key of keys) paths.add(key);
    },
    /** The block at `path`, or one inside it, is still unsettled. */
    covers: (path: string) =>
      [...paths].some((unsettled) => unsettled === path || unsettled.startsWith(`${path}.`)),
  };
}
