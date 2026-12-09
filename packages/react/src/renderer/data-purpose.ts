import type { DataRequest } from "../internal/contracts.ts";
import type { Target } from "../types.ts";

/**
 * Seam decision 8. `ctx.target` is "print" in all three print paths, so the data purpose is
 * derived from where the tree comes from:
 *   target="print" prop → "print" (wins over beforeprint) · offscreen print copy → "print" ·
 *   screen tree during beforeprint → "snapshot" · otherwise "screen".
 */
export function dataPurpose(input: {
  targetProp: Target;
  browserPrint: boolean;
  printCopy: boolean;
}): DataRequest["purpose"] {
  if (input.targetProp === "print" || input.printCopy) return "print";
  return input.browserPrint ? "snapshot" : "screen";
}
