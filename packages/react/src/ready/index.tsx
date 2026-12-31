// Readiness (T1.3). The logic lives in `controller.ts` (React-free, tested with `bun test`);
// this file is the thin React wrapper.
//
// DOM contract on the element `rootRef` points to (written imperatively):
//   - pending (a generation started and has not finished): `data-distill-ready` and
//     `data-distill-errors` are REMOVED (absent = not ready);
//   - ready: `data-distill-errors="<n>"` is set first, then `data-distill-ready="true"`, then `onReady`.
// Automation waits for `[data-distill-ready="true"]` and reads `data-distill-errors`.
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { DEFAULT_READY_TIMEOUT_MS } from "../internal/constants.ts";
import type { ReadinessProviderProps, UseBlockSettle } from "../internal/contracts.ts";
import { ATTR } from "../internal/contracts.ts";
import { BlockBinding, type ChildTree, type Hold, ReadinessCore } from "./controller.ts";

const ReadinessContext = createContext<ReadinessCore | null>(null);

function writeAttributes(
  el: HTMLElement | null,
  state: { ready: boolean; errors: number } | null,
): void {
  if (!el) return;
  if (state?.ready) {
    el.setAttribute(ATTR.errors, String(state.errors));
    el.setAttribute(ATTR.ready, "true");
  } else {
    el.removeAttribute(ATTR.ready);
    el.removeAttribute(ATTR.errors);
  }
}

// useLayoutEffect warns on the server in React 18; effects do not run there anyway.
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function normalizeTimeout(ms: number): number {
  return Number.isFinite(ms) && ms >= 0 ? ms : DEFAULT_READY_TIMEOUT_MS;
}

export function ReadinessProvider({
  generationKey,
  timeout,
  rootRef,
  onReady,
  onTimeout,
  onErrorKeys,
  children,
}: ReadinessProviderProps & {
  /**
   * Called before `onReady` with the keys of the blocks that failed or timed out, and again after it
   * whenever the failing blocks change.
   */
  onErrorKeys?(keys: readonly string[]): void;
}) {
  // Callbacks and the timeout are read through a ref: a new identity never starts a generation.
  const latest = useRef({ timeout, rootRef, onReady, onTimeout, onErrorKeys });
  const [core] = useState(
    () =>
      new ReadinessCore({
        timeout: () => normalizeTimeout(latest.current.timeout),
        onReady: (info, errorKeys) => {
          latest.current.onErrorKeys?.(errorKeys);
          latest.current.onReady(info);
        },
        onTimeout: (keys) => latest.current.onTimeout(keys),
        onErrorKeysChange: (keys) => latest.current.onErrorKeys?.(keys),
        onStateChange: (state) => writeAttributes(latest.current.rootRef.current, state),
      }),
  );
  // A layout effect runs after the children's layout effects but BEFORE any passive effect, so the
  // blocks' registration / settle effects (and a timeout they trigger) already see the latest
  // callbacks. The core reads them at call time (see "callbacks are read at call time" test).
  useIsomorphicLayoutEffect(() => {
    latest.current = { timeout, rootRef, onReady, onTimeout, onErrorKeys };
  });
  // The generation key changed (or unmount): stop the old generation and clear the root attributes
  // in the same commit, BEFORE paint, so a stale data-distill-ready="true" is never visible next to
  // new content. (SSR: a plain effect, which does not run there.)
  useIsomorphicLayoutEffect(() => {
    return () => {
      core.stop();
      writeAttributes(latest.current.rootRef.current, null);
    };
  }, [core, generationKey]);
  // Child effects (block registrations) run before this one in the same commit.
  useEffect(() => {
    core.start(generationKey);
    return () => core.stop();
  }, [core, generationKey]);
  return <ReadinessContext.Provider value={core}>{children}</ReadinessContext.Provider>;
}

const NOOP = () => {};

/**
 * Keeps the current generation from becoming ready while `held` (e.g. until a cell of a `repeat` knows whether it is
 * on screen: the blocks it mounts then are what `ready` waits for). Components that take turns use `useSharedHold`.
 */
export function useReadinessHold(key: string, held: boolean): void {
  const core = useContext(ReadinessContext);
  useEffect(() => {
    if (!core || !held) return;
    return core.hold(key).release;
  }, [core, key, held]);
}

/** Whether something is still held back, told by whoever knows it at the time. */
export interface SharedHold {
  set(held: boolean): void;
}

/**
 * One hold on `onReady` that components taking turns can set: it is not let go and taken again between them, which
 * would count a hold that timed out twice. The component that calls this lets it go when it leaves.
 */
export function useSharedHold(key: string): SharedHold {
  const core = useContext(ReadinessContext);
  const taken = useRef<Hold | null>(null);
  useEffect(
    () => () => {
      taken.current?.release();
      taken.current = null;
    },
    [core, key],
  );
  return useMemo(
    () => ({
      set(held) {
        if (held) taken.current ??= core?.hold(key) ?? null;
        else {
          taken.current?.release();
          taken.current = null;
        }
      },
    }),
    [core, key],
  );
}

/**
 * A hold on something that can fail (`Hold.fail`): `onAlone` runs when no block shows the failure. Leaving "failed"
 * for "waiting" is another attempt.
 */
export function useFailableHold(
  key: string,
  status: "waiting" | "failed" | "done",
  onAlone: () => void,
): void {
  const core = useContext(ReadinessContext);
  const hold = useRef<Hold | null>(null);
  const latest = useRef(onAlone);
  const held = status !== "done";
  const failed = status === "failed";
  useEffect(() => {
    latest.current = onAlone;
  });
  useEffect(() => {
    if (!core || !held) return;
    const own = core.hold(key);
    hold.current = own;
    return () => {
      hold.current = null;
      own.release();
    };
  }, [core, key, held]);
  useEffect(() => {
    if (failed) return hold.current?.fail(() => latest.current());
  }, [core, key, failed]);
}

/** While `active`, this component reports by itself what the hold `key` waits for (`ReadinessCore.standIn`). */
export function useStandIn(key: string, waiting: boolean, active = true): void {
  const core = useContext(ReadinessContext);
  useEffect(() => {
    if (core && active) return core.standIn(key, waiting);
  }, [core, key, waiting, active]);
}

/**
 * Joins a child tree to this one for each `key` (`ReadinessCore.join`): the tree is not ready until
 * `settle` hands over the child's error keys; `update` replaces them afterwards. The returned object
 * is stable.
 */
export function useChildTree(key: string): Pick<ChildTree, "settle" | "update"> {
  const core = useContext(ReadinessContext);
  const child = useRef<ChildTree | null>(null);
  useEffect(() => {
    if (!core) return;
    const joined = core.join();
    child.current = joined;
    return () => {
      child.current = null;
      joined.leave();
    };
  }, [core, key]);
  const [handle] = useState<Pick<ChildTree, "settle" | "update">>(() => ({
    settle: (errorKeys) => child.current?.settle(errorKeys),
    update: (errorKeys) => child.current?.update(errorKeys),
  }));
  return handle;
}

export const useBlockSettle: UseBlockSettle = (key, async, inputs) => {
  const core = useContext(ReadinessContext);
  const [binding] = useState(() => new BlockBinding());
  const reportSettled = binding.reporter(key, inputs);
  // oxlint-disable react/exhaustive-deps -- `inputs` is read once at attach; later changes are sent by the commit effect below
  useEffect(() => {
    if (!core) return;
    binding.attach(core, key, inputs);
    return () => binding.detach();
  }, [core, key, binding]);
  // oxlint-enable react/exhaustive-deps
  useEffect(() => {
    binding.commit(inputs, async, reportSettled);
  });
  return core ? reportSettled : NOOP;
};
