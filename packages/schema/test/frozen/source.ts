// Reads export names and type declarations from TypeScript text: the declaration files tsc emits
// (`emitDeclarations`), so that every signature is written out. TypeScript 7 has no stable compiler API,
// so this is a small reader for what tsc writes. A shape it does not understand throws, and nothing is
// stored by guess.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import type { Arg, Member, Param, Signature, TypeShape } from "./additive.ts";

const REPO = resolve(import.meta.dir, "../../../..");

/**
 * Emits the declarations of the given tsconfig projects into one temporary directory. `at` names the
 * declaration file of a source file; `remove` deletes the directory.
 */
export function emitDeclarations(projects: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "distill-dts-"));
  const remove = () => rmSync(dir, { recursive: true, force: true });
  try {
    for (const project of projects)
      execFileSync(
        join(REPO, "node_modules/.bin/tsc"),
        ["-p", join(REPO, project), "--noEmit", "false", "--declaration", "--emitDeclarationOnly"]
          // Without a rootDir tsc stops; files outside it would be written beside their sources.
          .concat("--outDir", dir, "--rootDir", REPO),
        { encoding: "utf8", stdio: "pipe" },
      );
  } catch (error) {
    remove();
    throw new Error(`tsc could not emit declarations: ${(error as { stdout?: string }).stdout}`);
  }
  const at = (source: string) => join(dir, relative(REPO, source).replace(/\.tsx?$/, ".d.ts"));
  return { at, remove };
}

/** The source without comments; string and template literals are kept. */
export function stripComments(text: string): string {
  return text.replace(
    /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
    (_, literal: string | undefined) => literal ?? " ",
  );
}

export const read = (file: string): string => stripComments(readFileSync(file, "utf8"));

/** Every name the source exports, as "value name" or "type name", sorted. */
export function exportNames(source: string): string[] {
  const out: string[] = [];
  const statement = /^export\s+(type\s+)?(\{[^}]*\}|\*|\w+)(?:\s+(\w+))?/gm;
  for (const [all, typeOnly, what = "", name] of stripComments(source).matchAll(statement)) {
    if (what.startsWith("{")) {
      for (const item of what.slice(1, -1).split(",")) {
        const parts = item.trim().split(/\s+/).filter(Boolean);
        if (parts.length === 0) continue;
        const isType = Boolean(typeOnly) || (parts[0] === "type" && parts.length > 1);
        out.push(`${isType ? "type" : "value"} ${parts.at(-1)}`);
      }
    } else if (["const", "function", "class", "enum"].includes(what) && name) {
      out.push(`value ${name}`);
    } else if (what === "interface" && name) {
      out.push(`type ${name}`);
    } else if (typeOnly && /^\w+$/.test(what)) {
      // `export type Name = …`: the keyword was taken as the type-only marker.
      out.push(`type ${what}`);
    } else {
      throw new Error(`cannot read the export statement \`${all}\``);
    }
  }
  return out.sort();
}

/** The order of a baseline must not depend on the machine or its locale. */
export const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Splits at `separators` that are not inside brackets or strings. */
function split(text: string, separators: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = "";
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = "";
    } else if (c === '"' || c === "'" || c === "`") quote = c;
    else if ("{([<".includes(c)) depth++;
    else if ("})]".includes(c) || (c === ">" && text[i - 1] !== "=")) depth--;
    else if (depth === 0 && separators.includes(c)) {
      out.push(text.slice(start, i));
      start = i + 1;
    }
  }
  out.push(text.slice(start));
  return out.map((part) => part.trim()).filter(Boolean);
}

/** One spelling for one type, however Oxfmt wrapped it. */
const tidy = (text: string): string =>
  text
    .replace(/\s+/g, " ")
    .replace(/([([{<]) /g, "$1")
    .replace(/[,;]? ([)\]}>])/g, "$1")
    .replace(/^[|&] /, "")
    .trim();

type Kind = "interface" | "type" | "const" | "function" | "class";
type Space = "type" | "value";
/** `head` is what stands before the body (generics, `extends`). */
type Declaration = { file: string; kind: Kind; head: string; body: string };

/** Where the bracket opened at `open` is closed, or -1. */
function closing(text: string, open: number): number {
  let depth = 0;
  let quote = "";
  for (let i = open; i < text.length; i++) {
    const c = text[i]!;
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = "";
    } else if (c === '"' || c === "'" || c === "`") quote = c;
    else if ("{([<".includes(c)) depth++;
    else if ("})]".includes(c) || (c === ">" && text[i - 1] !== "=")) {
      if (--depth === 0) return i;
    }
  }
  return -1;
}

/** The index of the first of `wanted` outside brackets and strings (`=>` is not `=`), or -1. */
function find(text: string, wanted: string): number {
  let quote = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = "";
    } else if (c === '"' || c === "'" || c === "`") quote = c;
    else if (wanted.includes(c) && !(c === "=" && text[i + 1] === ">")) return i;
    else if ("{([<".includes(c)) {
      const end = closing(text, i);
      if (end < 0) return -1;
      i = end;
    }
  }
  return -1;
}

/** Every declaration of `name` in `file` in the type or the value space; a function may have several. */
function declarations(file: string, name: string, space: Space): Declaration[] {
  const text = read(file);
  const kinds = space === "type" ? "interface|type|class" : "const|function|class";
  const pattern = new RegExp(`^(?:export )?(?:declare )?(${kinds}) ${name}(?![\\w$])`, "gm");
  return [...text.matchAll(pattern)].map((match) => {
    const kind = match[1] as Kind;
    const rest = text.slice(match.index + match[0].length);
    const fail = () => new Error(`${file}: cannot read the declaration of ${name}`);
    if (kind === "interface" || kind === "class") {
      const open = find(rest, "{");
      const end = open < 0 ? -1 : closing(rest, open);
      if (end < 0) throw fail();
      return { file, kind, head: rest.slice(0, open), body: rest.slice(open + 1, end) };
    }
    const end = find(rest, ";");
    if (end < 0) throw fail();
    const statement = rest.slice(0, end);
    if (kind !== "type") return { file, kind, head: "", body: statement.trim() };
    const equals = find(statement, "=");
    if (equals < 0) throw fail();
    return { file, kind, head: statement.slice(0, equals), body: statement.slice(equals + 1) };
  });
}

export type Packages = Record<string, string>;

function target(from: string, specifier: string, packages: Packages): string | undefined {
  if (packages[specifier]) return packages[specifier];
  if (!specifier.startsWith(".")) return undefined;
  const path = resolve(dirname(from), specifier);
  const emitted = `${path.replace(/\.tsx?$/, "")}.d.ts`;
  return [
    path,
    `${path}.ts`,
    `${path}.tsx`,
    emitted,
    join(path, "index.ts"),
    join(path, "index.d.ts"),
  ]
    .filter((p) => /\.tsx?$/.test(p))
    .find((p) => existsSync(p));
}

/** Finds `name` as seen from `file`: declared there, or imported / re-exported from another file. */
function lookup(
  file: string,
  name: string,
  space: Space,
  packages: Packages,
  seen = new Set<string>(),
): Declaration[] {
  if (seen.has(`${file}:${name}`)) return [];
  seen.add(`${file}:${name}`);
  const local = declarations(file, name, space);
  if (local.length > 0) return local;
  const statement = /^(?:import|export)\s+(?:type\s+)?\{([^}]*)\}\s*from\s*"([^"]+)"/gm;
  for (const [, items = "", specifier = ""] of read(file).matchAll(statement)) {
    for (const item of items.split(",")) {
      const parts = item
        .trim()
        .replace(/^type /, "")
        .split(/\s+as\s+/);
      if (parts.at(-1) !== name) continue;
      const next = target(file, specifier, packages);
      if (next) return lookup(next, parts[0]!, space, packages, seen);
    }
  }
  return [];
}

function members(body: string): Record<string, Member> {
  const out: Record<string, Member> = {};
  for (const part of split(body, ";,")) {
    // What a class keeps to itself is not public.
    if (/^(private |#private$)/.test(part)) continue;
    const match = /^(readonly )?("[^"]*"|'[^']*'|\[[^\]]*\]|[\w$]+)(\?)?\s*([\s\S]*)$/.exec(part);
    if (!match || !/^[:(<]/.test(match[4]!))
      throw new Error(`cannot read the type member \`${part}\``);
    const [, readonly, key = "", optional, rest = ""] = match;
    const type = tidy(rest.replace(/^:/, ""));
    // Overloads of one method are one entry.
    const before = Object.hasOwn(out, key) ? out[key] : undefined;
    out[key] = { optional: Boolean(optional), type: before ? `${before.type}; ${type}` : type };
    if (readonly) out[key].readonly = true;
  }
  return out;
}

/** `<…>` at the start of `text`, and what follows it. */
function generics(text: string): { params: Param[]; rest: string } {
  const trimmed = text.trim();
  if (!trimmed.startsWith("<")) return { params: [], rest: trimmed };
  const end = closing(trimmed, 0);
  if (end < 0) throw new Error(`cannot read the type parameters \`${trimmed}\``);
  const params = split(trimmed.slice(1, end), ",").map((part): Param => {
    const equals = find(part, "=");
    const declared = equals < 0 ? part : part.slice(0, equals);
    const match = /^((?:const |in |out )*[\w$]+)(?:\s+extends\s+([\s\S]+?))?\s*$/.exec(declared);
    if (!match) throw new Error(`cannot read the type parameter \`${part}\``);
    const param: Param = { name: match[1]! };
    if (match[2]) param.constraint = tidy(match[2]);
    if (equals >= 0) param.default = tidy(part.slice(equals + 1));
    return param;
  });
  return { params, rest: trimmed.slice(end + 1).trim() };
}

function signature(text: string): Signature {
  const { params, rest } = generics(text);
  const end = rest.startsWith("(") ? closing(rest, 0) : -1;
  const returns = end < 0 ? "" : rest.slice(end + 1).trim();
  if (!returns.startsWith(":")) throw new Error(`cannot read the signature \`${text}\``);
  const args = split(rest.slice(1, end), ",").map((part): Arg => {
    const colon = find(part, ":");
    if (colon < 0) throw new Error(`cannot read the parameter \`${part}\``);
    const name = part.slice(0, colon).trim();
    const spread = name.startsWith("...") ? "..." : "";
    return {
      optional: name.endsWith("?") || spread !== "",
      type: spread + tidy(part.slice(colon + 1)),
    };
  });
  return { generics: params, args, returns: tidy(returns.slice(1)) };
}

/** The whole of `text` is one brace group, and not a mapped type. */
const isLiteral = (text: string) =>
  text.startsWith("{") &&
  closing(text, 0) === text.length - 1 &&
  !/^\{\s*([+-]?readonly )?\[\s*[\w$]+ in /.test(text);

const literal = (text: string) => members(text.slice(1, -1));

/** The parts of a union as stored; one part for anything else. */
export const unionParts = (type: string): string[] => split(type, "|");

/** A string, number or boolean literal, `null` or `undefined`. */
export const isLiteralType = (type: string): boolean =>
  /^("(\\.|[^"\\])*"|'(\\.|[^'\\])*'|-?\d+(\.\d+)?|true|false|null|undefined)$/.test(type);

/** The members of a union part that is an object literal. */
export const objectMembers = (part: string): Record<string, Member> | undefined =>
  isLiteral(part) ? literal(part) : undefined;

function typeShape(text: string): TypeShape {
  // What Zod infers is frozen by the JSON Schema, not by its text.
  if (/^z\.(output|input|infer)</.test(text)) return { inferred: true };
  const unions = split(text, "|");
  if (unions.length > 1) return { union: unions.map(tidy).sort() };
  const single = text.replace(/^\|/, "").trim();
  if (single.endsWith("[]")) {
    const element = single.slice(0, -2).replace(/^readonly /, "");
    if (isLiteral(element)) {
      const shape: TypeShape = { members: literal(element), bases: [], array: true };
      return single.startsWith("readonly ") ? { ...shape, readonly: true } : shape;
    }
  }
  const parts = split(single, "&");
  if (parts.some(isLiteral))
    return {
      members: Object.assign({}, ...parts.filter(isLiteral).map(literal)),
      bases: parts.filter((p) => !isLiteral(p)).map(tidy),
    };
  return { union: [tidy(single)] };
}

/** The strings of `readonly ["a", "b"]`. */
function tuple(text: string): string[] | undefined {
  const items = /^(?:readonly )?\[([\s\S]*)\]$/.exec(text)?.[1];
  const values = items === undefined ? [] : split(items, ",").map(tidy);
  return values.length > 0 && values.every((v) => v.startsWith('"')) ? values.sort() : undefined;
}

function constShape(body: string): TypeShape {
  if (body.startsWith("=")) {
    // `declare const X = "…"`: the value may change (VERSION), its type may not.
    const value = body.slice(1).trim();
    const type = value.startsWith('"')
      ? "string"
      : /^-?[\d_.]+$/.test(value)
        ? "number"
        : /^(true|false)$/.test(value)
          ? "boolean"
          : undefined;
    if (!type) throw new Error(`cannot read the constant \`${body}\``);
    return { union: [type] };
  }
  if (!body.startsWith(":")) throw new Error(`cannot read the constant \`${body}\``);
  const text = body.slice(1).trim();
  if (/^z\.Zod\w+</.test(text)) return { inferred: true };
  const values = tuple(text);
  if (!values) return typeShape(text);
  return text.startsWith("readonly ") ? { union: values, readonly: true } : { union: values };
}

function shapeOf(found: Declaration[], packages: Packages): TypeShape {
  const { file, kind, head, body } = found[0]!;
  if (kind === "function") return { signatures: found.map((d) => signature(d.body)) };
  if (kind === "const") return constShape(body);
  const { params, rest } = generics(head);
  const typed = (shape: TypeShape) => (params.length > 0 ? { ...shape, generics: params } : shape);
  if (kind === "interface" || kind === "class") {
    const bases = /\b(?:extends|implements)\b([\s\S]*)$/.exec(rest)?.[1];
    return typed({ members: members(body), bases: bases ? split(bases, ",").map(tidy) : [] });
  }
  const text = body.trim();
  // `(typeof NAMES)[number]`: the values are in the constant.
  const names = /^\(typeof (\w+)\)\[number\]$/.exec(text)?.[1];
  if (names) {
    const constant = lookup(file, names, "value", packages)[0]?.body.replace(/^:/, "").trim();
    const values = constant === undefined ? undefined : tuple(constant);
    if (values) return typed({ union: values });
  }
  return typed(typeShape(text));
}

/**
 * The shape of every root and of every type of this repository they refer to, transitively. A root is
 * a type name, or "type name" / "value name" as `exportNames` lists them; a value is stored as
 * "value name". `skip` are types that another check freezes.
 */
export function typeClosure(
  file: string,
  roots: string | readonly string[],
  packages: Packages,
  skip: readonly string[] = [],
): Record<string, TypeShape> {
  const out: Record<string, TypeShape> = {};
  const origin = new Map<string, string>();
  const queue: [string, string, Space, boolean][] = [roots].flat().map((root) => {
    const [first = "", second] = root.split(" ");
    return [file, second ?? first, first === "value" ? "value" : "type", true];
  });
  while (queue.length > 0) {
    const [from, name, space, required] = queue.shift()!;
    if (skip.includes(name)) continue;
    let found = lookup(from, name, space, packages);
    let at = space;
    // A reference may name a constant (`typeof X`).
    if (found.length === 0 && !required) found = lookup(from, name, (at = "value"), packages);
    if (found.length === 0) {
      if (required) throw new Error(`${from}: cannot find the exported ${space} ${name}`);
      continue;
    }
    const key = at === "value" ? `value ${name}` : name;
    const where = `${found[0]!.file}:${found[0]!.head}${found[0]!.body}`;
    const before = origin.get(key);
    if (before !== undefined) {
      if (before !== where) throw new Error(`two declarations are both called ${key}`);
      continue;
    }
    origin.set(key, where);
    const shape = (out[key] = shapeOf(found, packages));
    if ("inferred" in shape) continue;
    let text = found.map((d) => `${d.head} ${d.body}`).join(" ");
    // `import("./x.ts").Name`, as tsc writes a type the file does not import.
    text = text.replace(/import\("([^"]+)"\)\.(\w+)/g, (_, specifier: string, inner: string) => {
      const next = target(found[0]!.file, specifier, packages);
      if (next) queue.push([next, inner, "type", false]);
      return " ";
    });
    text = text.replace(/"(?:\\.|[^"\\\n])*"/g, '""');
    for (const [reference] of text.matchAll(/\b[A-Z]\w*\b/g))
      queue.push([found[0]!.file, reference, "type", false]);
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => byCodeUnit(a, b)));
}
