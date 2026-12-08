/** Pure state helpers of the renderer (React-free, bun-tested). */
import type { DistillState, SortSpec } from "../types.ts";

export const EMPTY_STATE: DistillState = { switch: {}, sort: {} };

export function initialState(defaultState: Partial<DistillState> | undefined): DistillState {
  return { ...EMPTY_STATE, ...defaultState };
}

/** JSON with sorted object keys: equal values give equal strings. */
export function stableStringify(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) => {
    if (v !== null && typeof v === "object" && !Array.isArray(v)) {
      return Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    }
    return v;
  });
}

export function statesEqual(a: DistillState, b: DistillState): boolean {
  return a === b || stableStringify(a) === stableStringify(b);
}

/** Controlled `state` is compared by value: an equal value keeps the previous identity. */
export function resolveControlledState(prev: DistillState | undefined, next: DistillState): DistillState {
  return prev !== undefined && statesEqual(prev, next) ? prev : next;
}

/** Returns the same object when nothing changes, so a no-op never starts a generation. */
export function applySwitch(state: DistillState, blockId: string, candidateId: string): DistillState {
  if (state.switch[blockId] === candidateId) return state;
  return { ...state, switch: { ...state.switch, [blockId]: candidateId } };
}

/**
 * Stores a table's requested sort as given. It is NOT sanitized here: R4 gives that to
 * `resolveEffectiveSort()` in the data layer, which the frame calls when it builds the request.
 */
export function applySort(state: DistillState, blockId: string, sort: SortSpec[]): DistillState {
  const prev = state.sort[blockId];
  if (prev !== undefined && stableStringify(prev) === stableStringify(sort)) return state;
  return { ...state, sort: { ...state.sort, [blockId]: sort } };
}
