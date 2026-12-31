// Reads a lazy part (`lazy-part.ts`) from a component.
import { createContext, useEffect, useState, useSyncExternalStore } from "react";
import type { LazyPart, LazyPartState } from "./lazy-part.ts";

/** Whether a throw from here ends in a block's fallback: true inside a chart block, false where a host draws alone. */
export const ThrowsToBlockContext = createContext(false);

export function useLazyPartState<T>(part: LazyPart<T>): LazyPartState<T> {
  return useSyncExternalStore(part.subscribe, part.getState, part.getServerState);
}

/**
 * Asks for the part when the component appears, and returns its state as this component sees it: a failure from before
 * it appeared is not its own, since appearing starts another attempt.
 */
export function useLazyPart<T>(part: LazyPart<T>): LazyPartState<T> {
  const state = useLazyPartState(part);
  const [since, setSince] = useState<number>();
  useEffect(() => {
    const attempt = part.load();
    if (part.getState().status !== "loaded") setSince(attempt);
  }, [part]);
  if (state.status === "failed" && (since === undefined || state.attempt < since))
    return { status: "loading", attempt: state.attempt, recovered: state.recovered };
  return state;
}
