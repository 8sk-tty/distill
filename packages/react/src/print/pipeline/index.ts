// STUB (stage 0). Owner from stage 2: T2.1. Keep the exported signature.
import { useState, type RefObject } from "react";
import type { DistillHandle, PrintStatus, UseDistillPrint } from "../../types.ts";

/** Print button hook (design ch.13): `const { print, status } = useDistillPrint(ref)`. */
export function useDistillPrint(ref: RefObject<DistillHandle | null>): UseDistillPrint {
  const [status, setStatus] = useState<PrintStatus>("idle");
  return {
    status,
    print: async () => {
      if (!ref.current) return;
      setStatus("preparing");
      try {
        await ref.current.print();
      } finally {
        setStatus("idle");
      }
    },
  };
}
