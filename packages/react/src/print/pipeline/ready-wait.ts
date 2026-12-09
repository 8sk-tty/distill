// Waiting for the print copy to settle (T2.1, design ch.7). The loop is pure over a `CopyProbe` so
// `bun test` covers it without a DOM; `env.ts` provides the DOM probe.

export interface CopyProbe {
  /** True while the container holds a print copy. */
  hasCopy(): boolean;
  /** The copy's own `data-distill-ready="true"`. */
  isReady(): boolean;
  /** Milliseconds on a monotonic clock. */
  now(): number;
  /** Resolves on the next change that may make the copy ready, after `ms`, or on abort. */
  waitChange(ms: number, signal: AbortSignal): Promise<void>;
  /** `document.fonts.ready` and two frames. */
  settle(signal: AbortSignal): Promise<void>;
}

/**
 * Resolves `true` when `window.print()` may run: the copy exists and is settled (or the cap ran out
 * with the copy still there: it prints as it is). `false` when there is nothing to print (no copy,
 * the copy went away) or the run was aborted.
 *
 * Readiness is re-checked after fonts and frames: the copy can start loading again meanwhile. All
 * rounds share ONE cap (`capMs` from the call), they do not each get a fresh one.
 */
export async function waitForSettledCopy(
  probe: CopyProbe,
  signal: AbortSignal,
  capMs: number,
): Promise<boolean> {
  const deadline = probe.now() + capMs;
  for (;;) {
    while (probe.hasCopy() && !probe.isReady() && !signal.aborted) {
      const left = deadline - probe.now();
      if (left <= 0) break;
      await probe.waitChange(left, signal);
    }
    if (signal.aborted || !probe.hasCopy()) return false;
    await probe.settle(signal);
    if (signal.aborted || !probe.hasCopy()) return false;
    if (probe.isReady() || probe.now() >= deadline) return true;
  }
}
