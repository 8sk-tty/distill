// "The user is back" fallback for when `afterprint` never comes (T2.1). Pure over its options so
// `bun test` covers it; `env.ts` wires focus / visibilitychange.

export interface ReturnGateOptions {
  /** Events this soon after arming are the dialog opening, not the user returning. */
  graceMs: number;
  isVisible(): boolean;
  /** Subscribes `handler` to the browser's return events; returns the unsubscribe. */
  listen(handler: () => void): () => void;
}

/**
 * Calls `cb` once the user is back. An event inside the grace period is DROPPED (not latched):
 * where print() returns before the dialog closes (Safari, iOS, Android) it is the dialog opening,
 * and ending the run then would pull the copy and the marker out from under an open dialog (a wrong
 * printout, worse than a bounded hang). After the grace, a visible event ends the run; an event
 * while hidden never counts. The returned dispose clears the timer and the listener.
 */
export function armReturnFallback(cb: () => void, options: ReturnGateOptions): () => void {
  let graceOver = false;
  const timer = setTimeout(() => {
    graceOver = true;
  }, options.graceMs);
  const unlisten = options.listen(() => {
    if (graceOver && options.isVisible()) cb();
  });
  return () => {
    clearTimeout(timer);
    unlisten();
  };
}
