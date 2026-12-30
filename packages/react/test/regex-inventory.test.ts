// m9.md: every regular expression of the schema, react and cli sources takes under 250 ms on 100,000
// hostile characters. The expressions are read from the sources, so a new one fails here until it is
// added to the list below (and is then timed with the others).
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { SEMVER_PATTERN } from "../../schema/src/semver.ts";
import { UNSAFE_TEXT } from "../../schema/src/filter-state.ts";
import { FORMULA_START, INNER_RUN } from "../src/blocks/table/csv.ts";

const PACKAGES = join(import.meta.dir, "../..");

/** A token of transpiled code: comments and JSX are gone, so only strings can hide a `/`. */
interface Token {
  kind: "regex" | "word" | "text" | "punct";
  value: string;
}

/** The words after which a `/` starts a regular expression and does not divide. */
const BEFORE_REGEX = new Set(
  "await case delete do else in instanceof new of return throw typeof void yield".split(" "),
);

function tokens(code: string): Token[] {
  const out: Token[] = [];
  const braces: ("block" | "template")[] = [];
  let at = 0;
  /** The literal part of a template from `from` up to its end or its next `${`. */
  const template = (from: number): number => {
    let i = from;
    while (code[i] !== "`" && !code.startsWith("${", i)) i += code[i] === "\\" ? 2 : 1;
    if (code[i] === "`") return i + 1;
    braces.push("template");
    return i + 2;
  };
  const push = (kind: Token["kind"], end: number): void => {
    out.push({ kind, value: code.slice(at, end) });
    at = end;
  };
  while (at < code.length) {
    const char = code[at] as string;
    const last = out.at(-1);
    const word = /[\p{ID_Continue}$#]+/uy;
    word.lastIndex = at;
    if (/\s/.test(char)) at += 1;
    else if (word.test(code)) push("word", word.lastIndex);
    else if (char === '"' || char === "'") {
      let i = at + 1;
      while (code[i] !== char) i += code[i] === "\\" ? 2 : 1;
      push("text", i + 1);
    } else if (char === "`") push("text", template(at + 1));
    else if (char === "{") {
      braces.push("block");
      push("punct", at + 1);
    } else if (char === "}") {
      if (braces.pop() === "template") push("text", template(at + 1));
      else push("punct", at + 1);
    } else if (
      char === "/" &&
      (!last ||
        (last.kind === "punct" && last.value !== ")" && last.value !== "]") ||
        (last.kind === "word" && BEFORE_REGEX.has(last.value)))
    ) {
      let i = at + 1;
      for (let inClass = false; inClass || code[i] !== "/"; i += 1) {
        if (code[i] === "\\") i += 1;
        else if (code[i] === "[") inClass = true;
        else if (code[i] === "]") inClass = false;
        if (i >= code.length) throw new Error(`unterminated regex: ${code.slice(at, at + 40)}`);
      }
      i += 1;
      while (/[a-z]/.test(code[i] ?? "")) i += 1;
      push("regex", i);
    } else push("punct", at + 1);
  }
  return out;
}

/** The regular expressions of one source: its literals, `RegExp(` calls and Zod `.regex(` calls. */
function sites(source: string): string[] {
  const code = new Bun.Transpiler({ loader: "tsx" }).transformSync(source);
  const all = tokens(code);
  return all.flatMap((token, i) => {
    if (token.kind === "regex") return [token.value];
    const called = all[i + 1]?.value === "(";
    const constructor = token.value === "RegExp" && called;
    const zod = token.value === "regex" && all[i - 1]?.value === "." && called;
    if (!constructor && !zod) return [];
    // A call is listed with its first argument: `RegExp(x`, `.regex(x`.
    const first = all[i + 2]?.value ?? "";
    return [`${zod ? "." : ""}${token.value}(${first.startsWith("/") ? "/…/" : first}`];
  });
}

async function inventory(): Promise<string[]> {
  const found: string[] = [];
  for (const file of new Bun.Glob("{schema,react,cli}/src/**/*.{ts,tsx}").scanSync(PACKAGES)) {
    const source = await Bun.file(join(PACKAGES, file)).text();
    for (const site of sites(source)) found.push(`${file} ${site}`);
  }
  return found.sort();
}

/** What a call site of `inventory()` compiles, when it is not a literal of the same file. */
const CALLS: Record<string, readonly RegExp[]> = {
  // A pattern of this file, picked by the field.
  "schema/src/header-text.ts .regex(pattern": [],
  "schema/src/document.ts .regex(/…/": [],
  "schema/src/format.ts .regex(/…/": [],
  "schema/src/theme.ts .regex(COLOR_PATTERN": [],
  "schema/src/semver.ts RegExp(`^(0|[1-9]\\\\d*)\\\\.(0|[1-9]\\\\d*)\\\\.(0|[1-9]\\\\d*)(?:-(${": [
    SEMVER_PATTERN,
  ],
  "schema/src/semver.ts .regex(SEMVER_PATTERN": [],
  "react/src/filters/search.tsx RegExp(UNSAFE_TEXT": [new RegExp(UNSAFE_TEXT, "g")],
  "react/src/blocks/insight/markdown-text.ts RegExp(`${": [new RegExp("\uE000(\\d+);", "g")],
  "react/src/blocks/table/csv.ts RegExp(`^(?:[\\\\t\\\\r\\\\n]|[${": [FORMULA_START],
  "react/src/blocks/table/csv.ts RegExp(`([;\\\\t\\\\r\\\\n][${": [INNER_RUN],
};

const EXPECTED: readonly string[] = [
  String.raw`cli/src/text.ts /#(?=#)/g`,
  String.raw`cli/src/text.ts /^(\s*):(?=:)/`,
  String.raw`cli/src/text.ts /[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/gu`,
  String.raw`cli/src/text.ts /[\u{7f}-\u{9f}\p{Zl}\p{Zp}\p{Bidi_Control}]/gu`,
  String.raw`cli/src/validate.ts /[\uD800-\uDBFF]$/`,
  String.raw`cli/src/validate.ts /^\u{feff}/u`,
  String.raw`react/src/blocks/chart/adapters/heatmap-logic.ts /[ ,.:;'|!iIjl]/`,
  String.raw`react/src/blocks/markdown/cost.ts /(?:^|[^\\])(?:\\\\)*\|$/`,
  String.raw`react/src/blocks/markdown/cost.ts /\\[\\|]|\|/g`,
  String.raw`react/src/blocks/markdown/cost.ts /\r\n?|\n/`,
  String.raw`react/src/blocks/markdown/cost.ts /\|$/`,
  String.raw`react/src/blocks/markdown/cost.ts /^ {0,3}(?:[-+*]|1([.)]))[ \t]+[^ \t]/`,
  String.raw`react/src/blocks/markdown/cost.ts /^( {0,3})(\d{1,9}[.)])[ \t]+[^ \t]/`,
  String.raw`react/src/blocks/markdown/cost.ts /^ {0,3}\|/`,
  String.raw`react/src/blocks/markdown/cost.ts /^[ \t]*$/`,
  String.raw`react/src/blocks/markdown/cost.ts /^[ \t]*:?-+:?[ \t]*$/`,
  String.raw`react/src/blocks/markdown/cost.ts /(?:[!"')*,.:;?\]_~]|&[A-Za-z]*;?)+/g`,
  String.raw`react/src/blocks/markdown/cost.ts /[\p{P}\p{S}]/u`,
  String.raw`react/src/blocks/markdown/cost.ts /[^\s<]+/g`,
  "react/src/blocks/markdown/cost.ts /\\\\[\\s\\S]|\\*+|_+|~+|[\\n\\r`<>[\\]()&!]/g",
  String.raw`react/src/blocks/markdown/cost.ts /\s/`,
  String.raw`react/src/blocks/markdown/cost.ts /www\.|https?:\/\//gi`,
  String.raw`react/src/blocks/chart/adapters/heatmap-logic.ts /[()tfr\-/]/`,
  String.raw`react/src/blocks/chart/adapters/heatmap-logic.ts /[0-9]/`,
  "react/src/blocks/chart/adapters/heatmap-logic.ts /[mwMW@%…]/",
  String.raw`react/src/blocks/chart/adapters/heatmap-logic.ts /\p{Lu}/u`,
  String.raw`react/src/blocks/chart/adapters/heatmap.tsx /[^A-Za-z0-9_-]/g`,
  String.raw`react/src/blocks/chart/index.tsx /[^\w-]/g`,
  String.raw`react/src/blocks/chart/index.tsx /[^\w-]/g`,
  String.raw`react/src/blocks/insight/claims.tsx /(\{claim\}|\{value\}|\{actual\})/`,
  String.raw`react/src/blocks/insight/claims.tsx /["\\\n]/g`,
  String.raw`react/src/blocks/insight/markdown-text.ts / {0,3}(?:>[ \t]?|[-*+][ \t]+|\d+[.)][ \t]+)/y`,
  "react/src/blocks/insight/markdown-text.ts /(?<!`)(`+)([^`\\n]|[^`\\n][^\\n]*?[^`\\n])\\1(?!`)/g",
  String.raw`react/src/blocks/insight/markdown-text.ts /(^|[^\w*])(\*{1,3})(?=[^*\s])([^*\n]*?[^*\s])\2(?![\w*])/g`,
  String.raw`react/src/blocks/insight/markdown-text.ts /(^|[^\w])_(?=[^_\s])([^_\n]*?[^_\s])_(?!\w)/g`,
  String.raw`react/src/blocks/insight/markdown-text.ts /(^|[^\w])__(?=[^_\s])([^_\n]*?[^_\s])__(?!\w)/g`,
  String.raw`react/src/blocks/insight/markdown-text.ts /(^|[^\w~])~~(?=[^~\s])([^~\n]*?[^~\s])~~(?![\w~])/g`,
  String.raw`react/src/blocks/insight/markdown-text.ts /<([A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*|[^\s<>@]+@[^\s<>]+)>/g`,
  String.raw`react/src/blocks/insight/markdown-text.ts /<\/?[A-Za-z]/g`,
  "react/src/blocks/insight/markdown-text.ts /\\\\([!-/:-@[-`{-~])/g",
  String.raw`react/src/blocks/insight/markdown-text.ts /\r\n|\r|\n/`,
  String.raw`react/src/blocks/insight/markdown-text.ts /\s+/g`,
  String.raw`react/src/blocks/insight/markdown-text.ts /\s+/g`,
  String.raw`react/src/blocks/insight/markdown-text.ts /\s/`,
  String.raw`react/src/blocks/insight/markdown-text.ts /^ {0,3}#{1,6}(?=[ \t]|$)/`,
  String.raw`react/src/blocks/insight/markdown-text.ts /^ {0,3}(?:([*_])(?:[ \t]*\1){2,}|=+)[ \t]*$/`,
  "react/src/blocks/insight/markdown-text.ts /^ {0,3}(?:`{3,}(?!`)(?![^\\n]*`)|~{3,}).*$/gm",
  String.raw`react/src/blocks/insight/markdown-text.ts /^[ \t]*[-|:][-|: \t]*$/`,
  String.raw`react/src/blocks/insight/markdown-text.ts /^[*_~\s]+$/`,
  "react/src/blocks/insight/markdown-text.ts RegExp(`${",
  String.raw`react/src/blocks/markdown/href.ts /^(?:https?|mailto):/i`,
  String.raw`react/src/blocks/markdown/href.ts /^https?:/i`,
  String.raw`react/src/blocks/markdown/limits.ts /[ \t]*(?:>|(?:[-+*]|\d{1,9}[.)])(?=[ \t])|\[\^(?:\\[^ \t]|[^\\\] \t]){1,999}\]:)/y`,
  String.raw`react/src/blocks/markdown/limits.ts /\r\n?|\n/`,
  String.raw`react/src/blocks/markdown/limits.ts /^[ \t]*(?:-[- \t]*|\*[* \t]*)$/`,
  String.raw`react/src/blocks/table/csv.ts /(?<![\s.])[\s.]+$/`,
  String.raw`react/src/blocks/table/csv.ts /[",;\t\r\n]/`,
  String.raw`react/src/blocks/table/csv.ts /[\p{Cc}\u061C\u200E\u200F\u2028-\u202E\u2066-\u2069<>:"/\\|?*]/gu`,
  String.raw`react/src/blocks/table/csv.ts /^[\p{Default_Ignorable_Code_Point}\s.\u2800]*$/u`,
  String.raw`react/src/blocks/table/csv.ts /^[\s.]+/`,
  String.raw`react/src/blocks/table/fit-columns.ts /[ \u2009]+/`,
  String.raw`react/src/blocks/table/row-height.tsx /^\d+(\.\d+)?px$/`,
  String.raw`react/src/data/url-allowlist.ts /%2f|%5c/i`,
  String.raw`react/src/data/url-allowlist.ts /[\t\n\r]/g`,
  String.raw`react/src/data/url-allowlist.ts /\||%7c/i`,
  String.raw`react/src/data/url-allowlist.ts /^(?:[a-z0-9_.-]+|\[[0-9a-f:.]+\])$/`,
  String.raw`react/src/data/url-allowlist.ts /^(?:\.|%2e){1,2}$/i`,
  String.raw`react/src/data/url-allowlist.ts /^[^:]*:\/*([^/]*)(.*)/`,
  String.raw`react/src/edit/limits.ts /\r?\n/`,
  String.raw`react/src/filters/date-range.tsx /^[1-9]\d{3}-/`,
  String.raw`react/src/filters/search.tsx RegExp(UNSAFE_TEXT`,
  String.raw`react/src/filters/summary.tsx /\{(\w+)\}/`,
  String.raw`react/src/i18n/index.ts /\uffe5/g`,
  String.raw`react/src/i18n/index.ts /\{(\w+)\}/g`,
  String.raw`react/src/i18n/index.ts /^(\d{4})-(\d{2})-(\d{2})$/`,
  String.raw`react/src/i18n/index.ts /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:?\d{2})$/i`,
  String.raw`react/src/i18n/index.ts /^[A-Z]{3}$/`,
  String.raw`react/src/i18n/index.ts /^ja(?:[-_]|$)/i`,
  String.raw`react/src/internal/block-dom-id.ts /[^A-Za-z0-9_-]/g`,
  String.raw`react/src/internal/block-dom-id.ts /^[0-9-]/`,
  String.raw`react/src/internal/origin.ts /^data:image\/(?:png|jpeg|webp|gif);base64,/`,
  String.raw`react/src/preview/collect.ts /\bprint\b/`,
  String.raw`react/src/preview/collect.ts /\bprint\b/`,
  String.raw`react/src/print/cover/page-style.ts /^[A-Za-z0-9 ]$/`,
  String.raw`react/src/print/cover/page-style.ts /^[A-Za-z0-9]$/`,
  String.raw`react/src/renderer/diagnostics.ts /([^.[\]]+)|\[(\d+)\]/g`,
  String.raw`react/src/renderer/replica.tsx /\.replicas\[\d+\]$/`,
  String.raw`react/src/renderer/root.ts /[-_]/`,
  String.raw`react/src/slides/follow-slide.ts /[.[\]]+/`,
  String.raw`react/src/slides/plan/markdown.ts /( {2}|\\)\r?$/`,
  String.raw`react/src/slides/plan/markdown.ts /\\\r?$/`,
  String.raw`react/src/slides/plan/markdown.ts /^(#{1,6})\s/`,
  String.raw`react/src/slides/plan/markdown.ts /^([-*+]\s|\d+[.)]\s)/`,
  "react/src/slides/plan/markdown.ts /^(`{3,}|~{3,})/",
  String.raw`react/src/slides/plan/markdown.ts /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/`,
  String.raw`react/src/slides/plan/markdown.ts /^\||\|$/g`,
  String.raw`react/src/slides/plan/plan.ts /([^.[\]]+)|\[(\d+)\]/g`,
  String.raw`react/src/slides/titles.ts /[\u3040-\u30ff\u3400-\u9fff]/`,
  String.raw`react/src/theme/index.ts /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/`,
  String.raw`react/src/ui/choice-keys.ts /[A-Za-z0-9-]/`,
  "react/src/blocks/table/csv.ts RegExp(`([;\\\\t\\\\r\\\\n][${",
  "react/src/blocks/table/csv.ts RegExp(`^(?:[\\\\t\\\\r\\\\n]|[${",
  String.raw`schema/src/blocks/props.ts /^(?:data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}|https:\/\/[^\s\u0000-\u001F\u007F-\u009F]+)$/`,
  String.raw`schema/src/dataset.ts /^https?:\/\/[^\s\u0000-\u001F\u007F-\u009F/?#][^\s\u0000-\u001F\u007F-\u009F]*$/`,
  "schema/src/document.ts .regex(/…/",
  "schema/src/document.ts .regex(/…/",
  String.raw`schema/src/document.ts /^[A-Z]{3}$/`,
  String.raw`schema/src/document.ts /^\d{4}-\d{2}-\d{2}$/`,
  String.raw`schema/src/filter-resolve.ts /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/`,
  String.raw`schema/src/filter-state.ts /[\u0000-\u001f\u007f-\u009f]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/`,
  String.raw`schema/src/filter-state.ts /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/`,
  String.raw`schema/src/filter.ts /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/`,
  "schema/src/format.ts .regex(/…/",
  String.raw`schema/src/format.ts /^[A-Z]{3}$/`,
  String.raw`schema/src/header-text.ts .regex(pattern`,
  String.raw`schema/src/header-text.ts /^(?:[^\u0000-\u0009\u000B-\u001F\u007F-\u009F\u061C\u200E\u200F\u2028-\u202E\u2066-\u2069]|\u000D(?=\u000A))*$/u`,
  String.raw`schema/src/header-text.ts /^[^\u0000-\u0009\u000B-\u001F\u007F-\u009F\u061C\u200E\u200F\u2028-\u202E\u2066-\u2069]*$/u`,
  String.raw`schema/src/header-text.ts /^[^\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u2028-\u202E\u2066-\u2069]*$/u`,
  String.raw`schema/src/parse.ts /([^.[\]]+)|\[(\d+)\]/g`,
  String.raw`schema/src/semver.ts .regex(SEMVER_PATTERN`,
  String.raw`schema/src/semver.ts /^\d+$/`,
  String.raw`schema/src/semver.ts /^\d+$/`,
  "schema/src/semver.ts RegExp(`^(0|[1-9]\\\\d*)\\\\.(0|[1-9]\\\\d*)\\\\.(0|[1-9]\\\\d*)(?:-(${",
  String.raw`schema/src/theme.ts .regex(COLOR_PATTERN`,
  String.raw`schema/src/theme.ts /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/`,
];

const LENGTHS = [1_000, 10_000, 100_000];
const UNITS = [
  ..."a0-.:/ \t\n\r=*_~`[](){}<>!@#|+\\\"'%?,;",
  "9.",
  "a.",
  "a-",
  "a ",
  " a",
  "**a",
  "*a_ ",
  "_a",
  "~~a",
  "`a",
  "[a](",
  "[a][",
  "![",
  "](",
  "<a",
  "<a:",
  "</",
  "a@",
  " #",
  "> ",
  "- ",
  "1. ",
  "\r\n",
  "{claim}",
  "\\[",
];
const PREFIXES = ["", "a", "# ", "# a", "<", "0.0.0-", "data:image/png;base64,", "https://"];
const SUFFIXES = ["", "!"];
/** A long run, other text, then the same again: what follows a run can make a pattern back off it. */
const MIDDLES = ["a", " ", "\n"];
const TAILS = ["b", " "];

const fill = (unit: string, length: number) =>
  unit.repeat(Math.ceil(length / unit.length)).slice(0, length);

/** The hostile inputs of one length, each with how it is written in a failure. */
function* hostile(length: number): Generator<[input: string, label: () => string]> {
  const name = (unit: string, count: number) => `${JSON.stringify(unit)} x ${count}`;
  for (const unit of UNITS) {
    const body = fill(unit, length);
    for (const prefix of PREFIXES)
      for (const suffix of SUFFIXES)
        yield [
          prefix + body + suffix,
          () => `${JSON.stringify(prefix)} + ${name(unit, length)} + ${JSON.stringify(suffix)}`,
        ];
    const run = fill(unit, length / 2);
    for (const middle of MIDDLES)
      for (const tail of TAILS)
        yield [
          run + middle + unit + fill(tail, length / 2),
          () =>
            `${name(unit, length / 2)} + ${JSON.stringify(middle + unit)} + ${name(tail, length / 2)}`,
        ];
  }
}

/**
 * The limit for one input. A linear pattern takes up to 36 ms on 100,000 characters on a laptop and up to 62 ms on a
 * CI runner; a quadratic one takes 460 ms on 12,500 characters and over 20 seconds on 100,000. The limit sits between.
 */
const MAX_MS = 250;

/** The first hostile input on which `pattern` takes MAX_MS or more, shortest length first. */
function slowInput(pattern: RegExp): string | undefined {
  // Every match position is tried (a sticky pattern is anchored by its caller).
  const flags = pattern.sticky || pattern.global ? pattern.flags : `${pattern.flags}g`;
  const re = new RegExp(pattern.source, flags);
  for (const length of LENGTHS)
    for (const [input, label] of hostile(length)) {
      // The fastest of three, so a busy machine does not fail a linear pattern.
      let best = Infinity;
      for (let run = 0; run < 3 && best >= MAX_MS; run += 1) {
        re.lastIndex = 0;
        const start = performance.now();
        input.replace(re, "");
        best = Math.min(best, performance.now() - start);
      }
      if (best >= MAX_MS) return `${label()}: ${Math.round(best)} ms`;
    }
  return undefined;
}

const found = await inventory();

describe("regular expressions of schema, react and cli", () => {
  test("the list is complete", () => {
    expect(found).toEqual([...EXPECTED].sort());
  });

  const literals = found.flatMap((entry): [string, RegExp][] => {
    const [, source, flags] = /^\S+ \/(.*)\/([a-z]*)$/s.exec(entry) ?? [];
    return source === undefined ? [] : [[entry, new RegExp(source, flags)]];
  });
  const called = Object.entries(CALLS).flatMap(([entry, patterns]) =>
    patterns.map((pattern): [string, RegExp] => [entry, pattern]),
  );

  test.each([...literals, ...called])(
    "%s",
    (_entry, pattern) => {
      expect(slowInput(pattern)).toBeUndefined();
    },
    60_000,
  );

  test("every call is explained", () => {
    const calls = found.filter((entry) => !/^\S+ \//.test(entry));
    expect([...new Set(calls)]).toEqual(Object.keys(CALLS).sort());
  });
});
