// Reads export names and type declarations from TypeScript source text. TypeScript 7 has no stable compiler
// API, so this is a small reader for the formatting this repository uses (Oxfmt). What it does not understand
// throws or stays as text, so a change of it is reported rather than missed.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { Member, TypeShape } from "./additive.ts";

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

type Declaration = { file: string; head: string; body: string; isInterface: boolean };

/** The declaration of `name` in `file`: `head` is what stands before the body (generics, `extends`). */
function declaration(file: string, name: string): Declaration | undefined {
  const text = read(file);
  const match = new RegExp(`^(?:export )?(interface|type) ${name}\\b`, "m").exec(text);
  if (!match) return undefined;
  const rest = text.slice(match.index + match[0].length);
  const isInterface = match[1] === "interface";
  let depth = 0;
  let open = -1;
  for (let i = 0; i < rest.length; i++) {
    const c = rest[i]!;
    if (depth === 0 && open < 0 && c === (isInterface ? "{" : "=")) {
      open = i;
      if (!isInterface) continue;
    }
    if ("{([<".includes(c)) depth++;
    else if ("})]".includes(c) || (c === ">" && rest[i - 1] !== "=")) depth--;
    if (depth !== 0 || open < 0) continue;
    if (c === (isInterface ? "}" : ";"))
      return {
        file,
        head: rest.slice(0, open),
        body: rest.slice(open + 1, i),
        isInterface,
      };
  }
  throw new Error(`${file}: cannot read the declaration of ${name}`);
}

export type Packages = Record<string, string>;

function target(from: string, specifier: string, packages: Packages): string | undefined {
  if (packages[specifier]) return packages[specifier];
  if (!specifier.startsWith(".")) return undefined;
  const path = resolve(dirname(from), specifier);
  return [path, `${path}.ts`, `${path}.tsx`, join(path, "index.ts")].find(
    (p) => /\.tsx?$/.test(p) && existsSync(p),
  );
}

/** Finds `name` as seen from `file`: declared there, or imported / re-exported from another source file. */
function lookup(
  file: string,
  name: string,
  packages: Packages,
  seen = new Set<string>(),
): Declaration | undefined {
  if (seen.has(`${file}:${name}`)) return undefined;
  seen.add(`${file}:${name}`);
  const local = declaration(file, name);
  if (local) return local;
  const statement = /^(?:import|export)\s+(?:type\s+)?\{([^}]*)\}\s*from\s*"([^"]+)"/gm;
  for (const [, items = "", specifier = ""] of read(file).matchAll(statement)) {
    for (const item of items.split(",")) {
      const parts = item
        .trim()
        .replace(/^type /, "")
        .split(/\s+as\s+/);
      if (parts.at(-1) !== name) continue;
      const next = target(file, specifier, packages);
      if (next) return lookup(next, parts[0]!, packages, seen);
    }
  }
  return undefined;
}

function members(body: string): Record<string, Member> {
  const out: Record<string, Member> = {};
  for (const part of split(body, ";,")) {
    const match = /^(?:readonly )?("[^"]*"|\[[^\]]*\]|[\w$]+)(\?)?\s*([\s\S]*)$/.exec(part);
    if (!match || !/^[:(<]/.test(match[3]!))
      throw new Error(`cannot read the type member \`${part}\``);
    const [, key = "", optional, rest = ""] = match;
    const type = tidy(rest.replace(/^:/, ""));
    // Overloads of one method are one entry.
    const before = out[key];
    out[key] = { optional: Boolean(optional), type: before ? `${before.type}; ${type}` : type };
  }
  return out;
}

const isLiteral = (text: string) => text.startsWith("{") && split(text, "&|").length === 1;

function shapeOf({ file, head, body, isInterface }: Declaration): TypeShape {
  if (isInterface) {
    const bases = /\bextends\b([\s\S]*)$/.exec(head)?.[1];
    return { members: members(body), bases: bases ? split(bases, ",").map(tidy) : [] };
  }
  const text = body.trim();
  // `(typeof NAMES)[number]`: the values are in the array.
  const names = /^\(typeof (\w+)\)\[number\]$/.exec(text)?.[1];
  if (names) {
    const array = new RegExp(`\\b${names}\\b[^=]*=\\s*\\[([^\\]]*)\\]`).exec(read(file))?.[1];
    if (array !== undefined) return { union: split(array, ",").map(tidy).sort() };
  }
  const unions = split(text, "|");
  if (unions.length > 1) return { union: unions.map(tidy).sort() };
  const parts = split(text.replace(/^\|/, ""), "&");
  if (parts.some(isLiteral))
    return {
      members: Object.assign({}, ...parts.filter(isLiteral).map((p) => members(p.slice(1, -1)))),
      bases: parts.filter((p) => !isLiteral(p)).map(tidy),
    };
  return { union: [tidy(text)] };
}

/**
 * The shape of `root` and of every type of this repository its members refer to, transitively. `skip` are
 * types that another check freezes.
 */
export function typeClosure(
  file: string,
  root: string,
  packages: Packages,
  skip: readonly string[] = [],
): Record<string, TypeShape> {
  const out: Record<string, TypeShape> = {};
  const done = new Set<string>(skip);
  const queue: [string, string][] = [[file, root]];
  while (queue.length > 0) {
    const [from, name] = queue.shift()!;
    if (done.has(name)) continue;
    const found = lookup(from, name, packages);
    if (!found) continue;
    done.add(name);
    out[name] = shapeOf(found);
    const text = `${found.head} ${found.body}`.replace(/"(?:\\.|[^"\\\n])*"/g, '""');
    for (const [reference] of text.matchAll(/\b[A-Z]\w*\b/g)) queue.push([found.file, reference]);
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}
