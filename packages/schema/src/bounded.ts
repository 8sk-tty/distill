// The pass over one unit of a document (a block, a dataset, a filter, meta, …) before Zod reads it
// (m9.md 3.2): what nests too deep or refers to itself is removed, and so is text over
// `maxStringLength`. The input is never changed; only what differs is copied.
import { isLongerThan } from "./limits.ts";
import { isExtensionKey } from "./extensible.ts";

/** How deep the values of a unit may nest; the unit itself is at 1. */
export const MAX_VALUE_DEPTH = 64;

export interface Cut {
  path: (string | number)[];
  kind: "long" | "deep";
}

/**
 * Paths inside a unit, array indexes written as `*`, e.g. `props.refs.*.label`.
 */
export interface UnitRules {
  /** Strings with a `maxLength` of their own in the JSON Schema: Zod checks those. */
  ownLimit?: ReadonlySet<string>;
  /** Not looked at here: checked on their own (`children`, `rows`, a repeat's template). */
  skip?: ReadonlySet<string>;
  /** Objects whose `x-*` keys hold extensions: cut for depth without a word, text kept. */
  extensible?: ReadonlySet<string>;
}

interface Done {
  out: unknown;
  /** Levels of objects and arrays in `out`, itself included. */
  height: number;
}

/** `value` within the limits (itself when nothing was cut) and what was cut. */
export function boundValue(
  value: unknown,
  maxStringLength: number,
  rules: UnitRules = {},
): { value: unknown; cuts: Cut[] } {
  const cuts: Cut[] = [];
  const ancestors = new Set<object>();
  // An object that many parents share is visited once; extensions, whose text is kept, apart.
  const loud = new Map<object, Done>();
  const silent = new Map<object, Done>();
  const path: (string | number)[] = [];
  const GONE = Symbol("gone");

  const visit = (v: unknown, pattern: string, depth: number, quiet: boolean): unknown => {
    if (typeof v === "string") {
      if (quiet || !isLongerThan(v, maxStringLength) || rules.ownLimit?.has(pattern)) return v;
      cuts.push({ path: [...path], kind: "long" });
      return GONE;
    }
    if (typeof v !== "object" || v === null) return v;
    const done = quiet ? silent : loud;
    const before = done.get(v);
    if (before && depth + before.height - 1 <= MAX_VALUE_DEPTH) return before.out;
    if (depth > MAX_VALUE_DEPTH || ancestors.has(v)) {
      if (!quiet) cuts.push({ path: [...path], kind: "deep" });
      return GONE;
    }
    ancestors.add(v);
    let height = 1;
    const enter = (key: string | number, child: unknown, at: string, hush: boolean): unknown => {
      path.push(key);
      const out = visit(child, at, depth + 1, hush);
      path.pop();
      if (typeof out === "object" && out !== null)
        height = Math.max(height, 1 + ((hush ? silent : loud).get(out)?.height ?? 0));
      return out;
    };
    const under = (key: string) => (pattern === "" ? key : `${pattern}.${key}`);

    let out: object = v;
    if (Array.isArray(v)) {
      const at = under("*");
      let next: unknown[] | undefined;
      v.forEach((item, i) => {
        const bounded = enter(i, item, at, quiet);
        if (bounded === item) next?.push(item);
        else {
          next ??= v.slice(0, i);
          if (bounded !== GONE) next.push(bounded);
        }
      });
      out = next ?? v;
    } else {
      let next: Record<string, unknown> | undefined;
      for (const key of Object.keys(v)) {
        const at = under(key);
        if (rules.skip?.has(at)) continue;
        const hush = quiet || (isExtensionKey(key) && (rules.extensible?.has(pattern) ?? false));
        const item = (v as Record<string, unknown>)[key];
        const bounded = enter(key, item, at, hush);
        if (bounded === item) continue;
        // A spread and `defineProperty`, not assignment: a key may be "__proto__".
        next ??= { ...(v as Record<string, unknown>) };
        if (bounded === GONE) delete next[key];
        else
          Object.defineProperty(next, key, {
            value: bounded,
            enumerable: true,
            writable: true,
            configurable: true,
          });
      }
      out = next ?? v;
    }
    ancestors.delete(v);
    const result = { out, height };
    done.set(v, result);
    // Looked up by the parent to know how tall its child is.
    done.set(out, result);
    return out;
  };

  const out = visit(value, "", 1, false);
  return { value: out === GONE ? undefined : out, cuts };
}
