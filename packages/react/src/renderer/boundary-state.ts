/** Pure state of the block error boundary (React-free; the class component only wires it). */
export interface BoundaryState {
  failed: boolean;
  error: unknown;
  /** The last `resetKey` prop: a new value gives a failed subtree another chance. */
  resetKey: unknown;
}

export const INITIAL_BOUNDARY: BoundaryState = {
  failed: false,
  error: undefined,
  resetKey: undefined,
};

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

/** Gives a failed subtree another chance under the same key. */
export function retried(state: BoundaryState): BoundaryState {
  return state.failed ? { ...INITIAL_BOUNDARY, resetKey: state.resetKey } : state;
}

/**
 * The `{kind:"render"}` event goes out once per (document version, node path). One guard lives
 * at renderer level and is shared by the screen tree and the print copy, so a boundary that
 * remounts, StrictMode, or the second tree never emits the same failure twice.
 */
export function createRenderEventGuard() {
  let version: number | undefined;
  let paths = new Set<string>();
  return {
    claim(documentVersion: number, nodePath: string): boolean {
      if (version !== documentVersion) {
        version = documentVersion;
        paths = new Set();
      }
      if (paths.has(nodePath)) return false;
      paths.add(nodePath);
      return true;
    },
  };
}

export type RenderEventGuard = ReturnType<typeof createRenderEventGuard>;
