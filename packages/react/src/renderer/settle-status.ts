/** Mirror of a block's settle status for `data-distill-status` (pure). */
import type { SettleStatus } from "../types.ts";

export type BlockStatus = "pending" | SettleStatus;

export interface StatusEntry {
  inputs: readonly unknown[];
  status: SettleStatus;
}

export function sameInputs(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
}

export function recordStatus(inputs: readonly unknown[], status: SettleStatus): StatusEntry {
  return { inputs, status };
}

/** "pending" until the block settled for these inputs; changed inputs reset it. */
export function entryStatus(
  entry: StatusEntry | undefined,
  inputs: readonly unknown[],
): BlockStatus {
  return entry !== undefined && sameInputs(entry.inputs, inputs) ? entry.status : "pending";
}

export interface AttrTarget {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
}

/**
 * Writes the status attribute straight on the element: it is NOT React state, so a settle never
 * re-renders the block frame (or a container's subtree). The JSX renders the constant "pending",
 * which React never rewrites, so the value written here survives re-renders.
 */
export function createStatusMirror(attr: string) {
  let entry: StatusEntry | undefined;
  let current: readonly unknown[] | undefined;
  let target: AttrTarget | null = null;
  const write = (inputs: readonly unknown[]): void => {
    const status = entryStatus(entry, inputs);
    if (target !== null && target.getAttribute(attr) !== status) target.setAttribute(attr, status);
  };
  return {
    attach(el: AttrTarget | null): void {
      target = el;
    },
    /** The inputs of the newest render (called while rendering, like a ref write). */
    track(inputs: readonly unknown[]): void {
      current = inputs;
    },
    /**
     * An explicit `reportSettled` call of the block. The LAST explicit report wins, so a ref table
     * that failed and then recovers on retry leaves "error". (Documented divergence: readiness and
     * `data-distill-errors` keep the controller's first-status-per-inputs rule; this attribute only
     * mirrors what the block reported last.) A report made under inputs that are no longer the
     * newest is dropped (a late report of an old render).
     */
    report(status: SettleStatus, inputs: readonly unknown[]): void {
      if (current !== undefined && !sameInputs(current, inputs)) return;
      entry = recordStatus(inputs, status);
      write(inputs);
    },
    /**
     * The frame's automatic "success" for a non-async block, after the block's own effects. It never
     * overwrites a status already recorded for the same inputs (an explicit report, e.g. "error").
     */
    settleAuto(inputs: readonly unknown[]): void {
      if (current !== undefined && !sameInputs(current, inputs)) return;
      if (entry !== undefined && sameInputs(entry.inputs, inputs)) return;
      entry = recordStatus(inputs, "success");
      write(inputs);
    },
    /** The inputs may have changed: re-derive pending / status for the current ones. */
    sync(inputs: readonly unknown[]): void {
      current = inputs;
      write(inputs);
    },
  };
}
