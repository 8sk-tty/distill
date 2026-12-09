import { useCallback, useState, type RefObject } from "react";
import type { DistillHandle, PrintStatus, UseDistillPrint } from "../../types.ts";

export { OFFSCREEN, PRINT_PORTAL_ATTR } from "./offscreen.ts";

/**
 * Print button hook (design ch.13): `const { print, status } = useDistillPrint(ref)`.
 * `status` is "preparing" from the call until the print dialog closed and the copy was removed.
 */
export function useDistillPrint(ref: RefObject<DistillHandle | null>): UseDistillPrint {
  const [status, setStatus] = useState<PrintStatus>("idle");
  const print = useCallback(async () => {
    const handle = ref.current;
    if (!handle) return;
    setStatus("preparing");
    try {
      await handle.print();
    } finally {
      setStatus("idle");
    }
  }, [ref]);
  return { status, print };
}
