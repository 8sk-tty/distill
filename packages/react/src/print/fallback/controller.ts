import { ATTR } from "../../internal/contracts.ts";

/** The part of `window` the Ctrl+P fallback uses (a structural type, so tests can pass a fake). */
export interface PrintWindow {
  addEventListener(type: "beforeprint" | "afterprint", listener: () => void): void;
  removeEventListener(type: "beforeprint" | "afterprint", listener: () => void): void;
  document: { documentElement: { hasAttribute(name: string): boolean } };
}

/** Arms the "user is back" fallback: calls `cb` once, when the user returns; returns the dispose. */
export type ArmReturn = (cb: () => void) => () => void;

const noop = () => {};

/**
 * Wires the browser's own print (Ctrl+P) to `set`: true on `beforeprint`, false on `afterprint`.
 * `flush` wraps every change so React commits it before the browser lays the page out.
 *
 *  - While `html[data-distill-printing]` is set, the print is the button print or a target="print"
 *    mount, which have their own print tree: `beforeprint` is ignored then, so the screen tree is
 *    not switched to a second print tree.
 *  - `afterprint` restores the screen tree. The print media query is deliberately not watched: Chrome
 *    fires its change(matches: false) ~50ms after `beforeprint`, while the dialog is still open, so restoring
 *    on it would put the screen tree back before the browser lays out the print.
 *  - Where `afterprint` never comes (iOS Safari, Android; see `pipeline/return-gate.ts`) the snapshot would stay
 *    on screen for good. `armReturn` is the button pipeline's "user is back" fallback (focus / visibilitychange
 *    after a grace period): armed on `beforeprint`, it restores when it fires. `afterprint` restores at once and
 *    disposes it, a new `beforeprint` re-arms it, and the cleanup disposes it.
 *
 * Returns the cleanup. Without a window (SSR) nothing is attached.
 */
export function attachPrintSnapshot(
  win: PrintWindow | undefined,
  set: (active: boolean) => void,
  flush: (apply: () => void) => void,
  armReturn: ArmReturn = () => noop,
): () => void {
  if (!win) return noop;
  let active = false;
  let disposeReturn = noop;
  const clearReturn = () => {
    const dispose = disposeReturn;
    disposeReturn = noop;
    dispose();
  };
  const change = (next: boolean) => {
    if (active === next) return;
    active = next;
    flush(() => set(next));
  };
  const onBefore = () => {
    if (win.document.documentElement.hasAttribute(ATTR.printing)) return;
    change(true);
    clearReturn();
    disposeReturn = armReturn(() => {
      clearReturn();
      change(false);
    });
  };
  const onAfter = () => {
    clearReturn();
    change(false);
  };
  win.addEventListener("beforeprint", onBefore);
  win.addEventListener("afterprint", onAfter);
  return () => {
    win.removeEventListener("beforeprint", onBefore);
    win.removeEventListener("afterprint", onAfter);
    clearReturn();
  };
}
