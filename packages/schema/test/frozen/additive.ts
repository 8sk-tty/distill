// The additive-only checker of m10.md 3.1: compares the frozen v1.0.0 baseline with what the code has now and
// names every change a 1.x release must not make. Additions pass. It only reads; the baselines are written by
// `freeze:capture` (scripts/freeze-capture.ts) and by nothing else.

type Json = Record<string, any>;

/** Names of the baseline that are gone. */
export function missingNames(
  kind: string,
  base: readonly string[],
  now: readonly string[],
): string[] {
  const have = new Set(now);
  return base.filter((name) => !have.has(name)).map((name) => `${kind} removed: ${name}`);
}

/** Per document and mode: the "category/severity" pairs each code came out with. */
export type Observed = Record<string, Record<"tolerant" | "strict", Record<string, string[]>>>;

/**
 * What the frozen documents really report. A code a document already had keeps its class and severity. In
 * tolerant mode a document gets no code of v1.0.0 (`codes`) it did not have, warnings included, because it
 * would lose something it showed, and no new error either. In strict mode a new code is allowed, with a
 * changeset (m10.md 3.1).
 */
export function compareObserved(
  base: Observed,
  now: Observed,
  codes: ReadonlySet<string>,
): string[] {
  const out: string[] = [];
  for (const [doc, modes] of Object.entries(base)) {
    for (const mode of ["tolerant", "strict"] as const) {
      for (const [code, pairs] of Object.entries(now[doc]?.[mode] ?? {})) {
        const before = modes[mode][code];
        const added = pairs.filter((pair) => !before?.includes(pair));
        if (added.length === 0) continue;
        if (before)
          out.push(
            `diagnostic ${code}: class/severity changed in ${mode} mode on ${doc}: ` +
              `${before.join(", ")} -> ${added.join(", ")}`,
          );
        else if (mode === "tolerant" && added.some((pair) => pair.endsWith("/error")))
          out.push(`diagnostic ${code}: new tolerant-mode error on ${doc}`);
        else if (mode === "tolerant" && codes.has(code))
          out.push(`diagnostic ${code}: newly reported in tolerant mode on ${doc}`);
      }
    }
  }
  return out;
}

/** Defaults are equal. `atLeast` names are limits: they may grow, never shrink. */
/** How many places of the sources apply each value of one default. */
export type Places = { places: Record<string, number> };

const placesOf = (value: unknown): Record<string, number> | undefined =>
  typeof value === "object" && value !== null && "places" in value
    ? (value as Places).places
    : undefined;

/** More places for a value that was applied before are an addition; anything else is a change. */
const samePlaces = (base: Record<string, number>, now: Record<string, number>): boolean =>
  Object.keys(now).every((value) => value in base) &&
  Object.entries(base).every(([value, count]) => (now[value] ?? 0) >= count);

export function compareDefaults(
  base: Record<string, unknown>,
  now: Record<string, unknown>,
  atLeast: (name: string) => boolean = () => false,
): string[] {
  const out: string[] = [];
  for (const [name, value] of Object.entries(base)) {
    if (!(name in now)) {
      out.push(`default removed: ${name}`);
      continue;
    }
    const current = now[name];
    const places = placesOf(value);
    if (places) {
      const found = placesOf(current) ?? {};
      if (!samePlaces(places, found))
        out.push(
          `default changed: ${name} from ${JSON.stringify(places)} to ${JSON.stringify(found)}`,
        );
    } else if (atLeast(name)) {
      if (typeof current !== "number" || current < (value as number))
        out.push(`limit lowered: ${name} from ${value} to ${String(current)}`);
    } else if (JSON.stringify(current) !== JSON.stringify(value)) {
      out.push(
        `default changed: ${name} from ${JSON.stringify(value)} to ${JSON.stringify(current)}`,
      );
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// TypeScript declarations (see source.ts for how they are read)
// ---------------------------------------------------------------------------

export type Member = { optional: boolean; type: string };
export type Param = { name: string; constraint?: string; default?: string };
export type Arg = { optional: boolean; type: string };
export type Signature = { generics: Param[]; args: Arg[]; returns: string };
export type TypeShape = { generics?: Param[] } & (
  | { members: Record<string, Member>; bases: string[]; array?: boolean }
  | { union: string[] }
  | { signatures: Signature[] }
  /** Inferred by Zod: the JSON Schema check covers it. */
  | { inferred: true }
);

const HUMAN = "needs a human decision (compatible or narrowed cannot be told from the text)";

/** A new type parameter with a default is an addition; anything else is a change. */
const sameGenerics = (base: Param[] = [], now: Param[] = []): boolean =>
  base.every((param, i) => JSON.stringify(param) === JSON.stringify(now[i])) &&
  now.slice(base.length).every((param) => param.default !== undefined);

/** A call written for `base` still type-checks against `now` and returns the same. */
const stillAccepts = (base: Signature, now: Signature): boolean =>
  sameGenerics(base.generics, now.generics) &&
  base.returns === now.returns &&
  base.args.every((arg, i) => {
    const next = now.args[i];
    return next !== undefined && next.type === arg.type && (next.optional || !arg.optional);
  }) &&
  now.args.slice(base.args.length).every((arg) => arg.optional);

const shapeName = (shape: TypeShape): string =>
  ["members", "union", "signatures", "inferred"].find((key) => key in shape)! +
  ("array" in shape ? "[]" : "");

/**
 * `props` names the Renderer props interface: there, making a prop optional is fine. Everywhere else a type
 * the public surface refers to may gain union values, optional members, optional parameters and type
 * parameters with a default; every other change fails.
 */
export function compareTypes(
  base: Record<string, TypeShape>,
  now: Record<string, TypeShape>,
  props: string,
): string[] {
  const out: string[] = [];
  for (const [name, shape] of Object.entries(base)) {
    const label = name === props ? "prop" : `member of type ${name}:`;
    const current = now[name];
    if (!current) {
      out.push(`type removed: ${name}`);
      continue;
    }
    if (shapeName(shape) !== shapeName(current)) {
      out.push(`type ${name} changed shape: ${HUMAN}`);
      continue;
    }
    if (!sameGenerics(shape.generics, current.generics))
      out.push(`type ${name}: type parameters changed; ${HUMAN}`);
    if ("union" in shape) {
      for (const part of shape.union)
        if (!(current as typeof shape).union.includes(part))
          out.push(`type ${name} narrowed or changed: ${part} is gone; ${HUMAN}`);
    } else if ("signatures" in shape) {
      for (const signature of shape.signatures)
        if (!(current as typeof shape).signatures.some((next) => stillAccepts(signature, next)))
          out.push(`type ${name}: signature changed from ${JSON.stringify(signature)}; ${HUMAN}`);
    } else if ("members" in shape) {
      const { members, bases } = current as typeof shape;
      if (JSON.stringify(shape.bases) !== JSON.stringify(bases))
        out.push(`type ${name}: base types changed; ${HUMAN}`);
      for (const [key, member] of Object.entries(shape.members)) {
        const next = members[key];
        if (!next) {
          out.push(`${label} ${key} removed`);
          continue;
        }
        if (member.optional && !next.optional) out.push(`${label} ${key} made required`);
        if (!member.optional && next.optional && name !== props)
          out.push(`${label} ${key} made optional: ${HUMAN}`);
        if (member.type !== next.type)
          out.push(
            `${label} ${key} type changed from \`${member.type}\` to \`${next.type}\`: ${HUMAN}`,
          );
      }
      for (const [key, member] of Object.entries(members))
        if (!shape.members[key] && !member.optional) out.push(`${label} ${key} added as required`);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// JSON Schema: every document the baseline accepts must still be accepted
// ---------------------------------------------------------------------------

const LOWER = ["minimum", "exclusiveMinimum", "minLength", "minItems", "minProperties"];
const UPPER = ["maximum", "exclusiveMaximum", "maxLength", "maxItems", "maxProperties"];
/** Keywords this checker does not reason about: adding or changing one asks for a human. */
const OPAQUE = [
  "allOf",
  "not",
  "prefixItems",
  "if",
  "then",
  "else",
  "contains",
  "dependentRequired",
  "multipleOf",
];
const DISCRIMINATORS = ["type", "name", "kind", "control"];

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [value]);
const values = (s: Json): string[] | undefined =>
  "const" in s ? [JSON.stringify(s.const)] : s.enum?.map((v: unknown) => JSON.stringify(v));

export function compareJsonSchema(base: Json, now: Json): string[] {
  const active = new Set<string>();

  const deref = (s: any, root: Json): any =>
    s && typeof s === "object" && typeof s.$ref === "string"
      ? s.$ref
          .replace(/^#\/?/, "")
          .split("/")
          .filter(Boolean)
          .reduce((node: any, key: string) => node?.[key], root)
      : s;

  const tag = (s: any, root: Json): string | undefined => {
    const node = deref(s, root);
    const found = DISCRIMINATORS.flatMap((key) => {
      const value = node?.properties?.[key]?.const;
      return value === undefined ? [] : [`${key}=${value}`];
    });
    return found.length > 0 ? found.join(",") : undefined;
  };

  const walk = (rawA: any, rawB: any, path: string): string[] => {
    const ref = `${rawA?.$ref ?? ""}|${rawB?.$ref ?? ""}`;
    if (ref !== "|") {
      if (active.has(ref)) return [];
      active.add(ref);
    }
    try {
      return compare(deref(rawA, base), deref(rawB, now), path);
    } finally {
      if (ref !== "|") active.delete(ref);
    }
  };

  /** Each old branch must be accepted by some new one. */
  const branches = (a: any[], b: any[], path: string): string[] =>
    a.flatMap((old) => {
      const name = tag(old, base);
      const same = name === undefined ? [] : b.filter((s) => tag(s, now) === name);
      let best: string[] | undefined;
      for (const candidate of same.length > 0 ? same : b) {
        const found = walk(old, candidate, `${path}[${name ?? "branch"}]`);
        if (found.length === 0) return [];
        if (!best || found.length < best.length) best = found;
      }
      return best ?? [`${path}: branch ${name ?? JSON.stringify(old).slice(0, 80)} removed`];
    });

  const compare = (a: any, b: any, path: string): string[] => {
    if (b === true || b === undefined) return [];
    if (b === false) return a === false ? [] : [`${path}: nothing is accepted any more`];
    if (a === false || Object.keys(b).length === 0) return [];
    if (a === true || a === undefined) a = {};

    const unionA: any[] | undefined = a.anyOf ?? a.oneOf;
    const unionB: any[] | undefined = b.anyOf ?? b.oneOf;
    if (unionA) return branches(unionA, unionB ?? [b], path);
    if (unionB) return branches([a], unionB, path);

    const out: string[] = [];
    if (b.type !== undefined) {
      const types = list(b.type);
      if (a.type === undefined) {
        if (values(a) === undefined)
          out.push(`${path}: type restriction added (${types.join("|")})`);
      } else {
        const lost = list(a.type).filter(
          (t) => !types.includes(t) && !(t === "integer" && types.includes("number")),
        );
        if (lost.length > 0) out.push(`${path}: type narrowed, ${lost.join("|")} removed`);
      }
    }

    const oldValues = values(a);
    const newValues = values(b);
    if (newValues) {
      if (!oldValues) out.push(`${path}: enum restriction added`);
      else
        for (const v of oldValues)
          if (!newValues.includes(v)) out.push(`${path}: enum value removed: ${v}`);
    }

    for (const key of b.required ?? [])
      if (!(a.required ?? []).includes(key)) out.push(`${path}: required added: ${key}`);

    if (b.additionalProperties === false && a.additionalProperties !== false)
      out.push(`${path}: additionalProperties: false added to an existing object`);
    else if (typeof b.additionalProperties === "object" && a.additionalProperties !== false)
      out.push(...walk(a.additionalProperties, b.additionalProperties, `${path}.*`));

    for (const key of ["properties", "patternProperties"] as const) {
      for (const [name, sub] of Object.entries(a[key] ?? {})) {
        const next = b[key]?.[name];
        if (next === undefined) out.push(`${path}: ${key} removed: ${name}`);
        else out.push(...walk(sub, next, `${path}.${name}`));
      }
    }
    for (const key of ["items", "propertyNames"] as const)
      if (b[key] !== undefined) out.push(...walk(a[key], b[key], `${path}.${key}`));

    for (const key of LOWER)
      if (b[key] !== undefined && !(a[key] !== undefined && b[key] <= a[key]))
        out.push(`${path}: ${key} raised to ${b[key]}`);
    for (const key of UPPER)
      if (b[key] !== undefined && !(a[key] !== undefined && b[key] >= a[key]))
        out.push(`${path}: ${key} lowered to ${b[key]}`);
    for (const key of ["pattern", "format"])
      if (b[key] !== undefined && b[key] !== a[key])
        out.push(`${path}: ${key} added or changed; ${HUMAN}`);
    if (b.uniqueItems === true && a.uniqueItems !== true) out.push(`${path}: uniqueItems added`);
    for (const key of OPAQUE)
      if (b[key] !== undefined && JSON.stringify(a[key]) !== JSON.stringify(b[key]))
        out.push(`${path}: ${key} added or changed; ${HUMAN}`);
    return out;
  };

  return [...new Set(walk(base, now, "$"))];
}

/** Where `now` no longer holds what `base` held. Added keys are fine. */
function lost(base: unknown, now: unknown, path: string): string[] {
  if (Object.is(base, now)) return [];
  if (typeof base !== "object" || base === null) return [`${path} changed`];
  if (typeof now !== "object" || now === null || Array.isArray(base) !== Array.isArray(now))
    return [`${path} changed`];
  if (Array.isArray(base) && base.length !== (now as unknown[]).length)
    return [`${path} changed length`];
  return Object.entries(base).flatMap(([key, value]) =>
    Object.hasOwn(now, key)
      ? lost(value, (now as Record<string, unknown>)[key], `${path}.${key}`)
      : [`${path}.${key} removed`],
  );
}

/** The tolerant parse result of every frozen document still holds what it held at v1.0.0. */
export function compareParsed(
  base: Record<string, unknown>,
  now: Record<string, unknown>,
): string[] {
  return Object.entries(base).flatMap(([name, result]) =>
    lost(result, now[name], "result").map((line) => `parse result of ${name}: ${line}`),
  );
}
