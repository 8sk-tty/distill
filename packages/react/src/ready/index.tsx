// STUB (stage 0). Owner from stage 1: T1.3. Keep the exported signatures.
import { createContext, useContext, useEffect, useRef } from "react";
import type { ReadinessController, ReadinessProviderProps, UseBlockSettle } from "../internal/contracts.ts";
import { ATTR } from "../internal/contracts.ts";

const ReadinessContext = createContext<ReadinessController | null>(null);

export function ReadinessProvider({ generationKey, rootRef, onReady, children }: ReadinessProviderProps) {
  const controller = useRef<ReadinessController>({
    generation: 0,
    register: () => ({ settle: () => {}, unregister: () => {} }),
  });
  useEffect(() => {
    // Stub: ready right after mount, no error counting.
    const el = rootRef.current;
    el?.setAttribute(ATTR.ready, "true");
    el?.setAttribute(ATTR.errors, "0");
    onReady({ errors: 0 });
    return () => {
      el?.removeAttribute(ATTR.ready);
    };
  }, [generationKey]);
  return <ReadinessContext.Provider value={controller.current}>{children}</ReadinessContext.Provider>;
}

export const useBlockSettle: UseBlockSettle = (_key, _async, _inputs) => {
  useContext(ReadinessContext);
  return () => {};
};
