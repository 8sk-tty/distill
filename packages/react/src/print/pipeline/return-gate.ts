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
 * Calls `cb` once the user is back. An event inside the grace period is latched, not dropped: it is
 * honoured when the grace ends (if the page is visible then). An event while hidden never counts.
 * The returned dispose clears the timer and the listener.
 */
export function armReturnFallback(cb: () => void, options: ReturnGateOptions): () => void {
  let latched = false;
  let graceOver = false;
  const timer = setTimeout(() => {
    graceOver = true;
    if (latched && options.isVisible()) cb();
  }, options.graceMs);
  const unlisten = options.listen(() => {
    if (!options.isVisible()) return;
    if (graceOver) cb();
    else latched = true;
  });
  return () => {
    clearTimeout(timer);
    unlisten();
  };
}
