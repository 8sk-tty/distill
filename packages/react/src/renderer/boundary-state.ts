/** Pure state of the block error boundary (React-free; the class component only wires it). */
export interface BoundaryState {
  failed: boolean;
  error: unknown;
  /** Changes with the document: a new document gives a failed block another chance. */
  resetKey: unknown;
}

export const INITIAL_BOUNDARY: BoundaryState = { failed: false, error: undefined, resetKey: undefined };

export function deriveFromError(error: unknown): BoundaryState {
  return { failed: true, error, resetKey: undefined };
}

/**
 * `getDerivedStateFromProps`: remembers the reset key; a new key clears the failure.
 * `getDerivedStateFromError` cannot see props, so a failure that has no key yet adopts the
 * current one instead of being cleared by it.
 */
export function deriveFromProps(state: BoundaryState, resetKey: unknown): BoundaryState {
  if (Object.is(state.resetKey, resetKey)) return state;
  if (state.failed && state.resetKey === undefined) return { ...state, resetKey };
  return { ...INITIAL_BOUNDARY, resetKey };
}

/** The `{kind:"render"}` event goes out once per reset key (re-renders and StrictMode safe). */
export function createBoundaryGuard() {
  let last: { key: unknown } | undefined;
  return {
    claim(resetKey: unknown): boolean {
      if (last !== undefined && Object.is(last.key, resetKey)) return false;
      last = { key: resetKey };
      return true;
    },
  };
}
