/** R1 helpers: identities that must not leak into parsing, fetching or readiness (React-free). */
import type { ChartAdapter } from "../blocks/chart/adapter.ts";
import { adaptersKey } from "../blocks/chart/registry.ts";
import type { CursorResolver, Resolver, RowsResolver, DistillState } from "../types.ts";
import { stableStringify } from "./state.ts";

/** Keeps the previous array while its elements are the same. */
export function stableArray<T>(prev: readonly T[], next: readonly T[]): readonly T[] {
  if (prev.length === next.length && prev.every((v, i) => Object.is(v, next[i]))) return prev;
  return next;
}

export interface VersionedResult<R> {
  result: R;
  version: number;
}

/** The document version changes only when the parsed result identity changes. */
export function nextDocumentVersion<R>(
  prev: VersionedResult<R> | undefined,
  result: R,
): VersionedResult<R> {
  if (prev === undefined) return { result, version: 1 };
  if (Object.is(prev.result, result)) return prev;
  return { result, version: prev.version + 1 };
}

/** Seam decision 1: a stable primitive; a new `blocks` / `resolvers` identity is not an input. */
export function buildGenerationKey(input: {
  version: number;
  mode: string;
  target: string;
  state: DistillState;
  /** The tier decides which blocks are mounted (`hidden`), so a tier change is a new generation. */
  tier?: string;
  /** Another list of chart adapters draws the charts anew, so it is a new generation. */
  adapters?: readonly ChartAdapter[];
}): string {
  const { version, mode, target, state, tier, adapters = [] } = input;
  const at = tier === undefined ? "" : `|${tier}`;
  // Only slides on screen draw by `state.slide`; elsewhere it must not restart readiness.
  const { slide: _slide, ...rest } = state;
  const drawn = mode === "slides" && target !== "print" ? state : rest;
  const by = adapters.length === 0 ? "" : `|${adaptersKey(adapters)}`;
  return `${version}|${mode}|${target}${at}|${stableStringify(drawn)}${by}`;
}

/**
 * Rev 3 M5: `palette`, `imageOrigins` and `messages` are often written inline (`palette={[...]}`),
 * so they are compared by value: an equal value keeps the previous identity and starts no new
 * generation. Only JSON-like values (strings, numbers, arrays, plain objects) belong here.
 */
export function stableValue<T>(prev: T | undefined, next: T): T {
  return prev !== undefined && stableStringify(prev) === stableStringify(next) ? prev : next;
}

/**
 * Which resolvers exist, by name (not by identity). Only values that are functions count.
 * Used for `resolvers`, `cursorResolvers` and `rowsResolvers`.
 */
export function resolverKeyString(
  resolvers: Record<string, Resolver | CursorResolver | RowsResolver> | undefined,
): string {
  return Object.entries(resolvers ?? {})
    .filter(([, fn]) => typeof fn === "function")
    .map(([key]) => key)
    .sort()
    .join("\u0000");
}

export function resolverKeySet(keyString: string): ReadonlySet<string> {
  return new Set(keyString === "" ? [] : keyString.split("\u0000"));
}
