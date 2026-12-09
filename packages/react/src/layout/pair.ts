import type { PairForReport } from "../internal/contracts.ts";

/**
 * Report flow: half-width items pair up front to back, two at a time. A full-width item ends the
 * current pairing (halves never jump over it); an odd half is left alone (it stays half width, left).
 */
export const pairForReport: PairForReport = function pairForReport<T>(
  items: readonly { item: T; width: "full" | "half" }[],
) {
  const rows: (readonly [T] | readonly [T, T])[] = [];
  let pending: readonly [T] | undefined;
  for (const { item, width } of items) {
    if (width === "full") {
      if (pending) rows.push(pending);
      pending = undefined;
      rows.push([item]);
    } else if (pending) {
      rows.push([pending[0], item]);
      pending = undefined;
    } else {
      pending = [item];
    }
  }
  if (pending) rows.push(pending);
  return rows;
};
