// Reads a lazy part (`lazy-part.ts`) from a component.
import { createContext, useState, useSyncExternalStore } from "react";
import type { LazyPart, LazyPartState } from "./lazy-part.ts";

/** Whether a throw from here ends in a block's fallback: true inside a chart block, false where a host draws alone. */
export const ThrowsToBlockContext = createContext(false);

export function useLazyPartState<T>(part: LazyPart<T>): LazyPartState<T> {
  return useSyncExternalStore(part.subscribe, part.getState, part.getServerState);
}

const WAITING = { status: "loading", attempt: 0, recovered: 0 } as const;

/** A part as one component sees it: subscribing asks for it, and a failure of an earlier attempt is not shown. */
function viewOf<T>(part: LazyPart<T>) {
  let since = Number.POSITIVE_INFINITY;
  return {
    subscribe: (listener: () => void) => {
      const leave = part.subscribe(listener);
      since = part.load();
      return leave;
    },
    getState: (): LazyPartState<T> => {
      const state = part.getState();
      return state.status === "failed" && state.attempt < since ? WAITING : state;
    },
  };
}

/**
 * Asks for the part when the component appears, and returns its state as this component sees it: a failure from before
 * it appeared is not its own, since appearing starts another attempt. `part` is the same for the life of the component.
 */
export function useLazyPart<T>(part: LazyPart<T>): LazyPartState<T> {
  const [view] = useState(() => viewOf(part));
  return useSyncExternalStore(view.subscribe, view.getState, part.getServerState);
}
