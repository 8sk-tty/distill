/** R1 helpers: identities that must not leak into parsing, fetching or readiness (React-free). */
import type { Resolver, DistillState } from "../types.ts";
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
  /** The tier changes which blocks are shown (`layout.narrow.hidden`), so it re-arms readiness. */
  tier: string;
  state: DistillState;
}): string {
  const { version, mode, target, tier, state } = input;
  return `${version}|${mode}|${target}|${tier}|${stableStringify(state)}`;
}

/** Which resolvers exist, by name (not by identity). Only values that are functions count. */
export function resolverKeyString(resolvers: Record<string, Resolver> | undefined): string {
  return Object.entries(resolvers ?? {})
    .filter(([, fn]) => typeof fn === "function")
    .map(([key]) => key)
    .sort()
    .join("\u0000");
}

export function resolverKeySet(keyString: string): ReadonlySet<string> {
  return new Set(keyString === "" ? [] : keyString.split("\u0000"));
}
