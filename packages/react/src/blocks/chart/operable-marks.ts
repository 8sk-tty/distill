// Whether the marks of a drawing can be operated, said by the drawing (docs/design/v1/m8.md 3.8): only `MarkLayer`
// draws operable marks, so it reports here, and the keyboard trace beside the figure, the only reader, is not placed
// then. A store and not state of `Chart`, so that a report draws nothing else anew.
import { createContext } from "react";

export interface OperableMarks {
  /** The drawing has operable marks, until the returned function is called. */
  report(): () => void;
  subscribe(listener: () => void): () => void;
  some(): boolean;
}

export function createOperableMarks(): OperableMarks {
  const listeners = new Set<() => void>();
  let count = 0;
  const change = (by: number) => {
    count += by;
    for (const listener of listeners) listener();
  };
  return {
    report() {
      change(1);
      return () => change(-1);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    some: () => count > 0,
  };
}

export const OperableMarksContext = createContext<OperableMarks | undefined>(undefined);
