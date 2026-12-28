// The pass over one unit of a document (a block, a dataset, a filter, meta, …) before Zod reads it
// (m9.md 3.2): what nests too deep or refers to itself is removed, and so is text over
// `maxStringLength`. The input is never changed; only what differs is copied. What was removed is
// kept as a tree, which says which Zod issues a cut explains and where an element was in the input.
import type { z } from "zod";
import { isLongerThan } from "./limits.ts";
import { isExtensionKey } from "./extensible.ts";

/** How deep the values of a unit may nest; the unit itself is at 1. */
export const MAX_VALUE_DEPTH = 64;

export type CutKind = "long" | "deep";

export interface Cut {
  path: (string | number)[];
  kind: CutKind;
}

/**
 * What was removed at and below one value. Keys are those of the input. An object that appears in
 * several places shares its node, so the tree is no bigger than the objects visited.
 */
export interface CutNode {
  /** The value here was over a limit. */
  cut?: CutKind;
  /** The value here was removed because of a cut inside it (`UnitRules.whole`, `parts`). */
  dropped?: CutKind;
  /**
   * The nodes below, by key. A lone one is held without a Map (`key`, `only`): a document nested to
   * the limit has millions of those. Read with `childOf`.
   */
  key?: string | number;
  only?: CutNode;
  many?: Map<string | number, CutNode>;
  /** The input indexes, ascending, of the elements removed from the array here. */
  gone?: number[];
  /** Cuts here and below by kind, one for every path. */
  long: number;
  deep: number;
}

export function childOf(node: CutNode, key: string | number): CutNode | undefined {
  if (node.many) return node.many.get(key);
  return node.key === key ? node.only : undefined;
}

function addChild(node: CutNode, key: string | number, child: CutNode): void {
  if (node.many) node.many.set(key, child);
  else if (node.only) {
    node.many = new Map([
      [node.key as string | number, node.only],
      [key, child],
    ]);
    node.only = undefined;
  } else {
    node.key = key;
    node.only = child;
  }
  node.long += child.long;
  node.deep += child.deep;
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
  /** Removed whole when anything inside is cut: what is left of a condition would mean another. */
  whole?: ReadonlySet<string>;
  /**
   * Optional parts and list entries, with the keys they cannot do without: a cut of one of those
   * removes the part, so the block around it stays.
   */
  parts?: ReadonlyMap<string, readonly string[]>;
}

interface Done {
  out: unknown;
  /** Levels of objects and arrays in `out`, itself included. */
  height: number;
  node: CutNode | undefined;
}

/** A pattern that no rule names, for every place the rules say nothing about. */
const UNRULED = "\0";

/** Every pattern a rule names, and its ancestors: anywhere else the rules make no difference. */
function ruledPatterns(rules: UnitRules): Set<string> {
  const out = new Set([""]);
  for (const set of [rules.ownLimit, rules.skip, rules.extensible, rules.whole, rules.parts])
    for (const pattern of set?.keys() ?? []) {
      const parts = pattern.split(".");
      for (let i = 1; i <= parts.length; i++) out.add(parts.slice(0, i).join("."));
    }
  return out;
}

const leaf = (kind: CutKind): CutNode => ({
  cut: kind,
  long: kind === "long" ? 1 : 0,
  deep: kind === "deep" ? 1 : 0,
});

/** `value` within the limits (itself when nothing was cut) and what was removed, if anything. */
export function boundValue(
  value: unknown,
  maxStringLength: number,
  rules: UnitRules = {},
): { value: unknown; found: CutNode | undefined } {
  const ancestors = new Set<object>();
  const ruled = ruledPatterns(rules);
  // An object that many parents share is visited once for each way the rules read it; extensions,
  // whose text is kept, apart.
  const loud = new Map<string, Map<object, Done>>();
  const silent = new Map<string, Map<object, Done>>();
  // What was cut for depth holds at that depth only: higher up, more of it fits.
  const atDepth = new Map<Map<object, Done>, Map<object, Done>[]>();
  const GONE = Symbol("gone");
  // What the last `visit` removed, and how tall what it returned is.
  let found: CutNode | undefined;
  let height = 0;

  const visit = (v: unknown, pattern: string, depth: number, quiet: boolean): unknown => {
    found = undefined;
    height = 0;
    if (typeof v === "string") {
      if (quiet || !isLongerThan(v, maxStringLength) || rules.ownLimit?.has(pattern)) return v;
      found = leaf("long");
      return GONE;
    }
    if (typeof v !== "object" || v === null) return v;
    const done = quiet ? silent : loud;
    const read = ruled.has(pattern) ? pattern : "*";
    let memo = done.get(read);
    if (!memo) done.set(read, (memo = new Map()));
    const before = atDepth.get(memo)?.[depth]?.get(v) ?? memo.get(v);
    if (before && depth + before.height - 1 <= MAX_VALUE_DEPTH) {
      ({ node: found, height } = before);
      return before.out;
    }
    if (depth > MAX_VALUE_DEPTH || ancestors.has(v)) {
      if (!quiet) found = leaf("deep");
      return GONE;
    }
    ancestors.add(v);
    let tallest = 1;
    // Made only when something is removed: nearly every object of a document loses nothing.
    let node: CutNode | undefined;
    const removed = (): CutNode => (node ??= { long: 0, deep: 0 });
    const enter = (key: string | number, child: unknown, at: string, hush: boolean): unknown => {
      const out = visit(child, at, depth + 1, hush);
      if (found) addChild(removed(), key, found);
      if (typeof out === "object" && out !== null) tallest = Math.max(tallest, 1 + height);
      return out;
    };
    // Below the last pattern a rule names no path matters, so none is built: it would grow with
    // every level and key.
    const under = (key: string) =>
      !ruled.has(pattern) ? UNRULED : pattern === "" ? key : `${pattern}.${key}`;

    let out: unknown = v;
    if (Array.isArray(v)) {
      const at = under("*");
      let next: unknown[] | undefined;
      v.forEach((item, i) => {
        const bounded = enter(i, item, at, quiet);
        if (bounded === GONE) (removed().gone ??= []).push(i);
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

    // `node` is set by `enter`, which TypeScript does not follow.
    const here = node as CutNode | undefined;
    if (here) {
      const lost = rules.parts?.get(pattern)?.some((key) => {
        const child = childOf(here, key);
        return child?.cut ?? child?.dropped;
      });
      if (lost || (rules.whole?.has(pattern) && here.long + here.deep > 0)) {
        here.dropped = here.long > 0 ? "long" : "deep";
        out = GONE;
      }
    }
    let into = memo;
    if (here?.deep) {
      let levels = atDepth.get(memo);
      if (!levels) atDepth.set(memo, (levels = []));
      into = levels[depth] ??= new Map();
    }
    into.set(v, { out, height: tallest, node: here });
    found = here;
    height = tallest;
    return out;
  };

  const out = visit(value, "", 1, false);
  return { value: out === GONE ? undefined : out, found };
}

/**
 * The cuts in document order, at most `most` of each kind (an object used in many places has more
 * paths than can be listed), and how many of each kind are left out.
 */
export function listCuts(
  root: CutNode,
  most: number,
): { cuts: Cut[]; omitted: Record<CutKind, number> } {
  const cuts: Cut[] = [];
  const listed = { long: 0, deep: 0 };
  const path: (string | number)[] = [];
  const wanted = (node: CutNode) =>
    (node.long > 0 && listed.long < most) || (node.deep > 0 && listed.deep < most);
  const walk = (node: CutNode): void => {
    if (node.cut && listed[node.cut] < most) {
      cuts.push({ path: [...path], kind: node.cut });
      listed[node.cut]++;
    }
    if (node.only) enter(node.key as string | number, node.only);
    for (const [key, child] of node.many ?? []) {
      if (!wanted(node)) return;
      enter(key, child);
    }
  };
  const enter = (key: string | number, child: CutNode): void => {
    if (!wanted(child)) return;
    path.push(key);
    walk(child);
    path.pop();
  };
  walk(root);
  const omitted = { long: root.long - listed.long, deep: root.deep - listed.deep };
  return { cuts, omitted };
}

/** The index in the input of the element now at `index`, when the `gone` input indexes are removed. */
export function inputIndex(gone: readonly number[] | undefined, index: number): number {
  if (!gone) return index;
  // Counts the removed elements before it: those with at most `index` kept elements in front.
  let low = 0;
  let high = gone.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((gone[mid] as number) - mid <= index) low = mid + 1;
    else high = mid;
  }
  return index + low;
}

/** The unit paths as a tree; `unit` is the key in the unit map of the unit that sits here. */
interface Place {
  unit?: string;
  under: Map<PropertyKey, Place>;
}

/** Units are only ever added, so the tree of a map is up to date while its size is. */
const places = new WeakMap<ReadonlyMap<string, CutNode>, { size: number; root: Place }>();

function placesOf(units: ReadonlyMap<string, CutNode>): Place {
  let tree = places.get(units);
  if (!tree) places.set(units, (tree = { size: 0, root: { under: new Map() } }));
  if (tree.size === units.size) return tree.root;
  // A map keeps the order of insertion: only the keys after the ones already in the tree are new.
  let skip = tree.size;
  for (const unit of units.keys()) {
    if (skip > 0) {
      skip--;
      continue;
    }
    let place = tree.root;
    for (const key of JSON.parse(unit) as (string | number)[]) {
      let next = place.under.get(key);
      if (!next) place.under.set(key, (next = { under: new Map() }));
      place = next;
    }
    place.unit = unit;
  }
  tree.size = units.size;
  return tree.root;
}

/**
 * `path`, into a document whose units were bounded, as a path into the input. `units` holds what
 * was removed from each unit, keyed by the JSON of the unit's path in the input.
 */
export function writtenPath<T extends PropertyKey>(
  units: ReadonlyMap<string, CutNode>,
  path: readonly T[],
): T[] {
  if (units.size === 0) return [...path];
  const out: T[] = [];
  let node: CutNode | undefined;
  // Followed key by key: serialising every prefix of every path costs far more than the lookup.
  let place: Place | undefined = placesOf(units);
  for (const key of path) {
    if (place?.unit !== undefined) node = units.get(place.unit) ?? node;
    const written = (typeof key === "number" ? inputIndex(node?.gone, key) : key) as T;
    out.push(written);
    node = node && childOf(node, written as string | number);
    place = place?.under.get(written);
  }
  return out;
}

/** The kind of cut that can have caused `issue`, found at `path` of the bounded unit. */
function causeOf(
  root: CutNode,
  issue: z.core.$ZodIssue,
  path: readonly PropertyKey[],
): CutKind | undefined {
  let node = root;
  for (const key of path) {
    const removed = node.cut ?? node.dropped;
    if (removed) return removed;
    const at = typeof key === "number" ? inputIndex(node.gone, key) : (key as string);
    const next = childOf(node, at);
    if (!next) return undefined;
    node = next;
  }
  // Removing a value never adds a key.
  if (issue.code === "unrecognized_keys") return undefined;
  const removed = node.cut ?? node.dropped;
  if (removed) return removed;
  // Something is cut inside the value. That can leave a list too short, or a member of a union
  // without a part it needs; anything else (a refinement, say) is taken as a problem of its own.
  if (issue.code === "too_small" && issue.origin === "array" && node.gone)
    return node.long > 0 ? "long" : node.deep > 0 ? "deep" : undefined;
  if (issue.code === "invalid_union")
    for (const branch of issue.errors) {
      let kind: CutKind | undefined;
      const all = branch.every((sub) => {
        const cause = causeOf(root, sub, [...path, ...sub.path]);
        kind ??= cause;
        return cause !== undefined;
      });
      if (all && kind) return kind;
    }
  return undefined;
}

/** The kind of cut behind `issues` (paths below `prefix`), when cuts explain every one of them. */
export function cutBehind(
  root: CutNode,
  issues: readonly z.core.$ZodIssue[],
  prefix: readonly PropertyKey[] = [],
): CutKind | undefined {
  let kind: CutKind | undefined;
  for (const issue of issues) {
    const cause = causeOf(root, issue, [...prefix, ...issue.path]);
    if (!cause) return undefined;
    kind ??= cause;
  }
  return kind;
}
