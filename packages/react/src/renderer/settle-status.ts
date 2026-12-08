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
export function entryStatus(entry: StatusEntry | undefined, inputs: readonly unknown[]): BlockStatus {
  return entry !== undefined && sameInputs(entry.inputs, inputs) ? entry.status : "pending";
}
