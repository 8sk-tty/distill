// Logical-property sweep (M3 C2b): the files below must not use a physical direction (left / right) in a Tailwind
// class or a CSS property, so a right-to-left document does not have to be re-skinned later. LTR output is the same:
// in left-to-right text `start` is `left` and `end` is `right`.
//
// Scope = the files this sweep owns. Not scanned on purpose: blocks/markdown/** (another task), other blocks (their
// own tasks sweep them). Every physical use that stays is listed in ALLOWED with the reason; an entry that no
// longer matches fails the test, so the list cannot go stale.

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const SRC = join(import.meta.dirname, "../src");

function filesUnder(path: string): string[] {
  if (statSync(path).isFile()) return [path];
  return readdirSync(path).flatMap((name) => filesUnder(join(path, name)));
}

const SCOPE = [
  "blocks/insight",
  "blocks/kpi-grid",
  "blocks/table/parts.tsx",
  "ui/banner.tsx",
  "ui/select.tsx",
  "styles",
].flatMap((p) => filesUnder(join(SRC, p)));

/** Tailwind utilities with a physical side: `ds:<variants>:<-?><utility>-<left|right|l|r|...>`. */
const PHYSICAL_CLASS =
  /(?<![\w-])ds:(?:[\w[\]()=:&>*.-]+:)*-?(?:m[lr]|p[lr]|scroll-m[lr]|scroll-p[lr]|border-[lr]|rounded-[lr]|rounded-(?:t|b)[lr]|inset-[lrx]|left|right|text-left|text-right|float-(?:left|right)|clear-(?:left|right))(?:-[\w./[\]()%-]+)?(?![\w-])/g;

/** CSS properties / values with a physical side. */
const PHYSICAL_CSS =
  /(?<![\w-])(?:(?:margin|padding|border|scroll-margin|scroll-padding)-(?:left|right)(?:-[a-z]+)?|border-(?:top|bottom)-(?:left|right)-radius|left|right|(?:float|clear|text-align)(?=\s*:\s*(?:left|right)\b))\s*:\s*[^;}\n]*/g;

/** An inline `style={{ left: ... }}` / `style: { left }` in TSX: a physical offset the class check cannot see. */
const PHYSICAL_INLINE_STYLE =
  /style(?:=\{)?\s*:?\s*\{\s*\{?\s*(?:left|right|margin(?:Left|Right)|padding(?:Left|Right)|textAlign)\b[^}]*\}?/g;

interface Allowed {
  /** Path from src/. */
  file: string;
  /** Exact matched text (trimmed). */
  match: string;
  reason: string;
}

const ALLOWED: Allowed[] = [
  {
    file: "blocks/table/parts.tsx",
    match: "style: { left }",
    reason:
      "frozen-column offset: the sticky `left` is paired with the scroll-padding-left of the scroller (screen-table.tsx, not owned here) and pinned by a test; T4 moves both to inset-inline-start together",
  },
  {
    file: "styles/print/base.css",
    match: "left: auto !important",
    reason:
      "resets the PHYSICAL inline `left` that the off-screen portal sets (offscreen.ts, not owned here); `inset-inline-start` would map to `right` in RTL and leave the portal off-screen",
  },
];

function violations(file: string): string[] {
  const src = readFileSync(file, "utf8");
  const rel = relative(SRC, file);
  const found: string[] = [];
  if (file.endsWith(".css")) {
    // comments hold prose such as "left of the page"; drop them
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of code.matchAll(PHYSICAL_CSS)) found.push(m[0].trim());
  } else {
    // only class strings: a `ds:` token. Schema values such as `left` / `right` (column.align) are not classes.
    for (const m of src.matchAll(PHYSICAL_CLASS)) found.push(m[0]);
    for (const m of src.matchAll(PHYSICAL_INLINE_STYLE)) found.push(m[0].trim());
  }
  return found.map((m) => `${rel} :: ${m}`);
}

describe("logical properties (sweep scope)", () => {
  test("the scope really contains the files the sweep owns", () => {
    const rels = SCOPE.map((f) => relative(SRC, f));
    for (const must of [
      "blocks/insight/index.tsx",
      "blocks/kpi-grid/index.tsx",
      "blocks/table/parts.tsx",
      "ui/banner.tsx",
      "ui/select.tsx",
      "styles/theme.css",
      "styles/print/base.css",
    ])
      expect(rels).toContain(must);
  });

  test("no physical-direction class or CSS property, except the allowlist", () => {
    const allowed = new Set(ALLOWED.map((a) => `${a.file} :: ${a.match}`));
    const found = SCOPE.flatMap(violations);
    expect(found.filter((f) => !allowed.has(f))).toEqual([]);
  });

  test("every allowlist entry still matches, and carries a reason", () => {
    const found = new Set(SCOPE.flatMap(violations));
    for (const a of ALLOWED) {
      expect(a.reason.length, a.file).toBeGreaterThan(20);
      expect(found.has(`${a.file} :: ${a.match}`), `${a.file} :: ${a.match} is stale`).toBe(true);
    }
  });

  test("the matchers catch what they are meant to (so an empty result means something)", () => {
    const cls = (s: string) => [...s.matchAll(PHYSICAL_CLASS)].map((m) => m[0]);
    expect(
      cls('class="ds:pl-3 ds:mr-0.5 ds:border-l-2 ds:text-left ds:right-3 ds:hover:pr-2 ds:-ml-1"'),
    ).toEqual([
      "ds:pl-3",
      "ds:mr-0.5",
      "ds:border-l-2",
      "ds:text-left",
      "ds:right-3",
      "ds:hover:pr-2",
      "ds:-ml-1",
    ]);
    expect(
      cls("ds:ps-3 ds:me-0.5 ds:border-s-2 ds:text-start ds:end-3 ds:rounded-lg ds:p-0 ds:pt-2"),
    ).toEqual([]);
    const css = (s: string) => [...s.matchAll(PHYSICAL_CSS)].map((m) => m[0].trim());
    const inline = (s: string) => [...s.matchAll(PHYSICAL_INLINE_STYLE)].map((m) => m[0].trim());
    expect(inline("x ? {} : { 'data-x': '', style: { left } }")).toEqual(["style: { left }"]);
    expect(inline("<td style={{ textAlign: 'left' }} />")).toHaveLength(1);
    expect(inline("<td style={{ width: 3 }} />")).toEqual([]);
    expect(css("a{margin-left: 1px; padding-right:2px; left: 0; text-align: right}")).toEqual([
      "margin-left: 1px",
      "padding-right:2px",
      "left: 0",
      "text-align: right",
    ]);
    expect(
      css(
        "a{margin-inline-start: 1px; inset-inline-start: 0; text-align: start; float: inline-end}",
      ),
    ).toEqual([]);
  });
});
