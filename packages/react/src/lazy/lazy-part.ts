// A part of the library that is read with `import()` after the first load (docs/design/v1/m10-rc7.md 2). One part has
// one state per page, read synchronously through `useSyncExternalStore`: Ctrl+P draws in one synchronous pass, so
// neither `React.lazy` nor a state found out in an effect would do. React-free; `use-lazy-part.ts` reads it.

export type LazyPartState<T> = {
  /** Counts the attempts, from 1. An attempt is one read and, when that fails, one more. 0 = never asked for. */
  readonly attempt: number;
  /** How often an attempt succeeded after another had failed: 0 or 1, since a loaded part stays loaded. */
  readonly recovered: number;
} & (
  | { readonly status: "idle" | "loading" }
  | { readonly status: "loaded"; readonly part: T }
  | { readonly status: "failed"; readonly error: PartLoadError }
);

/** What a block throws when the part it is drawn with could not be read: a later attempt may still bring it. */
export class PartLoadError extends Error {
  override name = "PartLoadError";
}

export interface LazyPart<T> {
  /**
   * Starts an attempt, or joins the running one, and returns its number. After a failure it starts a new one; once
   * loaded it does nothing. Never call it on the server or while rendering.
   */
  load(): number;
  /** The same object until something changes. */
  getState(): LazyPartState<T>;
  /** What the server and a hydration see, whatever this page has read already. */
  getServerState(): LazyPartState<T>;
  subscribe(listener: () => void): () => void;
}

export function createLazyPart<T>(name: string, read: () => Promise<T>): LazyPart<T> {
  const initial = { status: "idle", attempt: 0, recovered: 0 } as const;
  let state = initial as LazyPartState<T>;
  const listeners = new Set<() => void>();
  const change = (next: LazyPartState<T>) => {
    state = next;
    for (const listener of [...listeners]) listener();
  };
  return {
    load() {
      if (state.status === "loading" || state.status === "loaded") return state.attempt;
      const attempt = state.attempt + 1;
      change({ status: "loading", attempt, recovered: 0 });
      // `async`: a `read` that throws at once is a failure like any other
      const once = async () => read();
      void once()
        .catch(once)
        .then(
          (part) => change({ status: "loaded", part, attempt, recovered: attempt > 1 ? 1 : 0 }),
          (cause: unknown) =>
            change({
              status: "failed",
              error: new PartLoadError(`distill could not load its ${name}`, { cause }),
              attempt,
              recovered: 0,
            }),
        );
      return attempt;
    },
    getState: () => state,
    getServerState: () => initial,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
