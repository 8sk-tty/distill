import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PAGE } from "../src/internal/geometry.ts";
import { PALETTE_PRESETS } from "../src/theme/palettes.ts";

/**
 * Guards the isolation guarantees of the shipped stylesheet (ADR 0003) on the real build output.
 * The CSS is built fresh on every run (same flags as `build:css`) into a temp file, so a stale
 * dist/styles.css can neither hide nor cause a failure. No new dependency: a small CSS parser below.
 */

// ---------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------

const PKG_DIR = join(import.meta.dir, "..");
let tmp = "";
let css = "";

beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), "distill-css-"));
  const out = join(tmp, "styles.css");
  const r = Bun.spawnSync(
    [
      join(PKG_DIR, "node_modules/.bin/tailwindcss"),
      "-i",
      "src/styles/index.css",
      "-o",
      out,
      "--minify",
    ],
    { cwd: PKG_DIR, stdout: "pipe", stderr: "pipe" },
  );
  if (r.exitCode !== 0) throw new Error(`tailwindcss build failed:\n${r.stderr.toString()}`);
  css = readFileSync(out, "utf8");
}, 30_000);
afterAll(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Minimal CSS parser (comments stripped; strings, escapes, parens and brackets respected)
// ---------------------------------------------------------------------------

interface Decl {
  kind: "decl";
  prop: string;
  value: string;
}
interface Rule {
  kind: "rule";
  selector: string;
  body: Node[];
}
interface At {
  kind: "at";
  name: string;
  prelude: string;
  body: Node[] | null;
}
type Node = Decl | Rule | At;

function stripComments(src: string): string {
  let out = "";
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < src.length && src[j] !== c) j += src[j] === "\\" ? 2 : 1;
      out += src.slice(i, j + 1);
      i = j;
    } else if (c === "\\") {
      out += src.slice(i, i + 2);
      i++;
    } else if (c === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      i = end === -1 ? src.length : end + 1;
    } else out += c;
  }
  return out;
}

/** Reads up to the next top-level `;`, `{` or `}`. */
function scan(src: string, start: number): { text: string; end: number; term: string } {
  let depth = 0;
  let i = start;
  for (; i < src.length; i++) {
    const c = src[i]!;
    if (c === "\\") i++;
    else if (c === '"' || c === "'") {
      i++;
      while (i < src.length && src[i] !== c) i += src[i] === "\\" ? 2 : 1;
    } else if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (depth <= 0 && (c === ";" || c === "{" || c === "}"))
      return { text: src.slice(start, i), end: i, term: c };
  }
  return { text: src.slice(start), end: src.length, term: "" };
}

function parseBlock(src: string, pos: { i: number }): Node[] {
  const nodes: Node[] = [];
  for (;;) {
    while (pos.i < src.length && /\s/.test(src[pos.i]!)) pos.i++;
    if (pos.i >= src.length) return nodes;
    if (src[pos.i] === "}") {
      pos.i++;
      return nodes;
    }
    const { text, end, term } = scan(src, pos.i);
    const chunk = text.trim();
    pos.i = end + 1;
    if (term === "{") {
      const body = parseBlock(src, pos);
      if (chunk.startsWith("@")) {
        const m = /^@([\w-]+)\s*([\s\S]*)$/.exec(chunk)!;
        nodes.push({ kind: "at", name: m[1]!, prelude: m[2]!.trim(), body });
      } else nodes.push({ kind: "rule", selector: chunk, body });
    } else if (chunk) {
      if (chunk.startsWith("@")) {
        const m = /^@([\w-]+)\s*([\s\S]*)$/.exec(chunk)!;
        nodes.push({ kind: "at", name: m[1]!, prelude: m[2]!.trim(), body: null });
      } else {
        const colon = chunk.indexOf(":");
        nodes.push({
          kind: "decl",
          prop: chunk.slice(0, colon).trim(),
          value: chunk.slice(colon + 1).trim(),
        });
      }
    }
    if (term === "}") {
      return nodes; // the terminating "}" was consumed by `pos.i = end + 1`
    }
    if (term === "") return nodes;
  }
}

function parse(src: string): Node[] {
  return parseBlock(stripComments(src), { i: 0 });
}

function splitTopLevel(s: string, sep: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let last = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (c === "\\") i++;
    else if (c === '"' || c === "'") {
      i++;
      while (i < s.length && s[i] !== c) i += s[i] === "\\" ? 2 : 1;
    } else if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (c === sep && depth === 0) {
      parts.push(s.slice(last, i).trim());
      last = i + 1;
    }
  }
  parts.push(s.slice(last).trim());
  return parts.filter(Boolean);
}

/** Whitespace and quotes removed, so `[data-theme="dark"]` and `[data-theme=dark]` compare equal. */
const norm = (s: string) => s.replace(/\s+/g, "").replace(/["']/g, "");

// ---------------------------------------------------------------------------
// Contract lists
// ---------------------------------------------------------------------------

const VARS = [
  "bg",
  "fg",
  "card",
  "card-fg",
  "muted",
  "muted-fg",
  "border",
  "primary",
  "primary-fg",
  "ring",
  "positive",
  "negative",
  "warning",
  "info",
  // chart-1..5 are not here: they are aliases of --ds-series-N now (the "M3 tokens" tests cover that chain)
  "radius",
  "font-sans",
] as const;

/** `--ds-X` -> the shadcn variable it reads (positive / warning / info / font-sans have none). */
const SHADCN: Record<string, string> = {
  bg: "background",
  fg: "foreground",
  card: "card",
  "card-fg": "card-foreground",
  muted: "muted",
  "muted-fg": "muted-foreground",
  border: "border",
  primary: "primary",
  "primary-fg": "primary-foreground",
  ring: "ring",
  negative: "destructive",
  radius: "radius",
};
/** The shadcn block also reads the host's `--chart-1..5` into `--ds-series-1..5` (checked separately). */
const SHADCN_CHART_NAMES = ["chart-1", "chart-2", "chart-3", "chart-4", "chart-5"];
const SHADCN_NAMES = new Set([...Object.values(SHADCN), ...SHADCN_CHART_NAMES]);

// The four host-dark selectors only apply while the root has no data-ds-scheme (an explicit `colorScheme`
// beats the host), or on a print-target root (it always has data-ds-scheme="light", but a `target="print"` mount
// shown on screen follows the host like any root without a scheme; @media print pins the light values); the fifth
// is the explicit dark scheme.
const NO_SCHEME = ":is(:not([data-ds-scheme]),[data-distill-target=print])";
const DARK_SELECTORS = [
  `.dark .ds-root${NO_SCHEME}`,
  `.ds-root.dark${NO_SCHEME}`,
  `[data-theme="dark"] .ds-root${NO_SCHEME}`,
  `.ds-root[data-theme="dark"]${NO_SCHEME}`,
  '.ds-root[data-ds-scheme="dark"]',
];
const DARK_SHADCN_SELECTORS = [
  `.dark .ds-root[data-ds-theme="shadcn"]${NO_SCHEME}`,
  `.ds-root.dark[data-ds-theme="shadcn"]${NO_SCHEME}`,
  `[data-theme="dark"] .ds-root[data-ds-theme="shadcn"]${NO_SCHEME}`,
  `.ds-root[data-theme="dark"][data-ds-theme="shadcn"]${NO_SCHEME}`,
];

/**
 * ALLOW-LIST of everything Tailwind v4 emits OUTSIDE `@layer distill` (documented in ADR 0003 note, T1.10):
 *  - `@layer properties;` and `@layer properties { @supports (<old Safari/Firefox only>) { *,:before,:after,::backdrop { --tw-*: initial } } }`
 *  - one `@property --tw-X { syntax; inherits:false; initial-value? }` per `--tw-*` variable a used utility needs.
 * It cannot be avoided from CSS: `ds:border` reads `var(--tw-border-style)` without a fallback, so Tailwind registers it.
 * Harmless: names are `--tw-*` (host Tailwind v4 registers identical definitions), `@property` is global but only
 * affects `--tw-*`, and the `@layer properties` rule is a separate, lowest-priority layer under an @supports gate.
 * The names below are the families the UI may use (transform translate, space/divide, border, typography, shadow,
 * ring, filter, outline). A name that is not listed (new utility family, e.g. gradients, backdrop-filter, duration)
 * fails this test: review it, then add it here.
 */
const ALLOWED_TW_PROPERTIES = [
  "blur",
  "border-style",
  "brightness",
  "contrast",
  "divide-y-reverse",
  "drop-shadow",
  "drop-shadow-alpha",
  "drop-shadow-color",
  "drop-shadow-size",
  "font-weight",
  "grayscale",
  "hue-rotate",
  "inset-ring-color",
  "duration",
  "ease",
  "inset-ring-shadow",
  "inset-shadow",
  "inset-shadow-alpha",
  "inset-shadow-color",
  "invert",
  "leading",
  "opacity",
  "outline-style",
  "ring-color",
  "ring-inset",
  "ring-offset-color",
  "ring-offset-shadow",
  "ring-offset-width",
  "ring-shadow",
  "saturate",
  "sepia",
  "shadow",
  "shadow-alpha",
  "shadow-color",
  "space-y-reverse",
  "tracking",
  "translate-x",
  "translate-y",
  "translate-z",
].map((n) => `--tw-${n}`);

// ---------------------------------------------------------------------------
// Analysis: returns violations and the lists the brief asks to print
// ---------------------------------------------------------------------------

interface FlatRule {
  selectors: string[];
  decls: Map<string, string>;
  index: number;
}
interface Analysis {
  violations: string[];
  /** `@property` at-rules, one per line: `--tw-x (syntax, inherits, initial)` */
  properties: string[];
  /** Every top-level item that is not inside `@layer distill*`. */
  outsideLayer: string[];
  /** Style rules inside `@layer distill*`, outside @media/@supports/@keyframes (the theme chain lives here). */
  rules: FlatRule[];
  /** All var() references: name -> selectors of the rules that use it. */
  varRefs: Map<string, Set<string>>;
}

const ALLOWED_SUBLAYERS = ["theme", "base", "utilities"];
const isDistillLayer = (name: string) => name === "distill" || name.startsWith("distill.");

function checkSelector(sel: string, out: string[]) {
  const stripped = sel.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, "");
  const n = norm(sel);
  const printing = n.startsWith("html[data-distill-printing]");
  const hasRoot = /\.ds-root(?![\w-])/.test(stripped);
  const hasDs = /\.ds\\:/.test(stripped);
  if (/:root|:host/.test(sel)) out.push(`selector uses :root/:host: ${sel}`);
  if (!hasRoot && !hasDs && !printing)
    out.push(`selector is not under .ds-root, a ds: class or html[data-distill-printing]: ${sel}`);
  // Host class names are forbidden: only .ds-root, .dark (host dark switch) and ds:-prefixed classes.
  const noAttr = sel.replace(/\[[^\]]*\]/g, "");
  for (const m of noAttr.matchAll(/\.((?:\\.|[\w-])+)/g)) {
    const c = m[1]!;
    if (c !== "ds-root" && c !== "dark" && !c.startsWith("ds\\:"))
      out.push(`selector references foreign class .${c}: ${sel}`);
  }
}

function analyze(src: string): Analysis {
  const a: Analysis = {
    violations: [],
    properties: [],
    outsideLayer: [],
    rules: [],
    varRefs: new Map(),
  };
  const v = a.violations;
  const nodes = parse(src);
  let index = 0;
  const noteProps = new Set<string>(); // variables declared in the `@layer properties` fallback block
  const propNames = new Set<string>(); // variables registered with @property

  const noteVars = (value: string, selectors: string[]) => {
    for (const m of value.matchAll(/var\(\s*(--[\w-]+)/g)) {
      const set = a.varRefs.get(m[1]!) ?? new Set<string>();
      selectors.forEach((s) => set.add(s));
      a.varRefs.set(m[1]!, set);
    }
  };

  const inside = (
    body: Node[],
    parentSelectors: string[],
    atDepth: number,
    inKeyframes: boolean,
    layer: string,
  ) => {
    const decls = new Map<string, string>();
    for (const n of body) if (n.kind === "decl") decls.set(n.prop, n.value);
    if (parentSelectors.length) {
      for (const [prop, value] of decls) {
        noteVars(value, parentSelectors);
        if (
          prop.startsWith("--ds-") &&
          !parentSelectors.every((s) => /\.ds-root(?![\w-])/.test(s))
        ) {
          v.push(`${prop} declared outside .ds-root: ${parentSelectors.join(", ")}`);
        }
        if (prop.startsWith("--distill-")) v.push(`${prop} must only be read, never declared`);
        // A ds: utility, or the elements that carry one: never a host's element inside a slot, whose own Tailwind
        // reads the same names.
        if (
          prop.startsWith("--tw-") &&
          !parentSelectors.every((s) => /\.ds\\:|^\.ds-root \[class\*="?ds(\\)?:"?\]$/.test(s))
        ) {
          v.push(`${prop} declared outside a ds: utility: ${parentSelectors.join(", ")}`);
        }
      }
      if (atDepth === 0 && !inKeyframes)
        a.rules.push({ selectors: parentSelectors, decls, index: index++ });
    }
    for (const n of body) {
      if (n.kind === "rule") {
        if (inKeyframes) continue; // `50%`, `from`, `to`
        let selectors = splitTopLevel(n.selector, ",");
        if (parentSelectors.length) {
          selectors = selectors.flatMap((s) =>
            parentSelectors.map((p) => (s.includes("&") ? s.replaceAll("&", p) : `${p} ${s}`)),
          );
        }
        selectors.forEach((s) => checkSelector(s, v));
        inside(n.body, selectors, atDepth, false, layer);
      } else if (n.kind === "at") {
        if (n.name === "layer") {
          // Sub-layers are only allowed directly under `@layer distill`, and only the three declared ones.
          for (const name of splitTopLevel(n.prelude, ",")) {
            if (!(layer === "distill" && ALLOWED_SUBLAYERS.includes(name)))
              v.push(`nested @layer ${name} inside @layer ${layer}`);
          }
        }
        if (n.body) {
          const childLayer = n.name === "layer" ? `${layer}.${n.prelude}` : layer;
          inside(
            n.body,
            parentSelectors,
            atDepth + (n.name === "layer" ? 0 : 1),
            inKeyframes || n.name.endsWith("keyframes"),
            childLayer,
          );
        }
      }
    }
  };

  for (const n of nodes) {
    if (n.kind === "at" && n.name === "layer" && n.body === null) {
      for (const name of splitTopLevel(n.prelude, ",")) {
        if (isDistillLayer(name)) continue;
        a.outsideLayer.push(`@layer ${name};`);
        if (name !== "properties") v.push(`unexpected top-level @layer statement: ${name}`);
      }
    } else if (n.kind === "at" && n.name === "layer") {
      if (isDistillLayer(n.prelude)) inside(n.body!, [], 0, false, n.prelude);
      else if (n.prelude === "properties") {
        a.outsideLayer.push(
          "@layer properties { @supports … { *,:before,:after,::backdrop { --tw-* } } }",
        );
        for (const child of n.body!) {
          const ok =
            child.kind === "at" &&
            child.name === "supports" &&
            child.body!.length === 1 &&
            child.body![0]!.kind === "rule" &&
            norm((child.body![0] as Rule).selector) === "*,:before,:after,::backdrop" &&
            (child.body![0] as Rule).body.every(
              (d) => d.kind === "decl" && d.prop.startsWith("--tw-"),
            );
          if (!ok) v.push("@layer properties has an unexpected shape");
          else {
            for (const d of (child.body![0] as Rule).body as Decl[]) noteProps.add(d.prop);
          }
        }
      } else v.push(`rule outside @layer distill: @layer ${n.prelude}`);
    } else if (n.kind === "at" && n.name === "property") {
      const decls = new Map(
        (n.body ?? []).filter((d): d is Decl => d.kind === "decl").map((d) => [d.prop, d.value]),
      );
      const initial = decls.get("initial-value");
      a.properties.push(
        `${n.prelude} (syntax ${decls.get("syntax")}, inherits ${decls.get("inherits")}${initial ? `, initial ${initial}` : ""})`,
      );
      a.outsideLayer.push(`@property ${n.prelude}`);
      if (!ALLOWED_TW_PROPERTIES.includes(n.prelude))
        v.push(`@property ${n.prelude} is not in the allow-list`);
      if (decls.get("inherits") !== "false")
        v.push(`@property ${n.prelude} must be inherits:false`);
      propNames.add(n.prelude);
    } else {
      const what =
        n.kind === "at"
          ? `@${n.name} ${n.prelude}`
          : n.kind === "rule"
            ? n.selector
            : (n as Decl).prop;
      a.outsideLayer.push(what);
      v.push(`outside @layer distill: ${what}`);
    }
  }
  // The fallback `*` block and the @property registrations must describe the same variables.
  if (JSON.stringify([...noteProps].sort()) !== JSON.stringify([...propNames].sort())) {
    v.push(
      `@layer properties declares ${[...noteProps].sort().join(",")} but @property registers ${[...propNames].sort().join(",")}`,
    );
  }
  return a;
}

// ---------------------------------------------------------------------------
// Colour helpers (contrast of the defaults)
// ---------------------------------------------------------------------------

function parseColour(raw: string): [number, number, number] {
  const s = raw.trim();
  let m = /^oklch\(\s*([\d.]+)(%?)\s*([\d.]+)\s+([\d.]+)/.exec(s);
  if (m) {
    const L = parseFloat(m[1]!) / (m[2] ? 100 : 1);
    const C = parseFloat(m[3]!);
    const h = (parseFloat(m[4]!) * Math.PI) / 180;
    const a = C * Math.cos(h);
    const b = C * Math.sin(h);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const ss = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [
      4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * ss,
      -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * ss,
      -0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * ss,
    ].map((x) => Math.min(1, Math.max(0, x))) as [number, number, number];
  }
  m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (m) {
    const hex = m[1]!.length === 3 ? [...m[1]!].map((c) => c + c).join("") : m[1]!;
    return [0, 2, 4].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
  }
  throw new Error(`cannot parse colour: ${raw}`);
}
const luminance = ([r, g, b]: [number, number, number]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
function contrast(fg: string, bg: string): number {
  const [x, y] = [luminance(parseColour(fg)), luminance(parseColour(bg))];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/** The default (last) fallback of `var(--distill-X, [var(--shadcn,] <default>))`. */
function defaultOf(value: string): string {
  const inner = value.slice(value.indexOf(",") + 1).replace(/\)$/, "");
  const parts = splitTopLevel(inner, ",");
  const last = parts[parts.length - 1]!;
  return last
    .replace(/^var\([^,]+,\s*/, "")
    .replace(/\)+$/, (m) => (last.startsWith("var(") ? "" : m));
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

function findRule(a: Analysis, selectors: string[], mustHave = "--ds-bg"): FlatRule {
  const want = selectors.map(norm).sort().join("|");
  const hit = a.rules.find(
    (r) => r.selectors.map(norm).sort().join("|") === want && r.decls.has(mustHave),
  );
  if (!hit) throw new Error(`no rule for selector list: ${selectors.join(", ")}`);
  return hit;
}

describe("dist/styles.css isolation (ADR 0003)", () => {
  test("build produces a non-empty stylesheet", () => {
    expect(css.length).toBeGreaterThan(1000);
  });

  test("(1)(2)(3)(4) every rule is layered, no preflight, selectors scoped, no :root/:host", () => {
    const a = analyze(css);
    expect(a.violations).toEqual([]);
    // Parsed tree, not a regex: every top-level node is `@layer` or `@property`; nothing else (no bare rules, no preflight).
    for (const n of parse(css)) {
      expect(n.kind === "at" && (n.name === "layer" || n.name === "property")).toBe(true);
    }
  });

  test("(6) @property at-rules and rules outside @layer distill are exactly the documented allow-list", () => {
    const a = analyze(css);
    console.log(`@property at-rules (${a.properties.length}):\n  ${a.properties.join("\n  ")}`);
    console.log(
      `outside @layer distill (${a.outsideLayer.length}):\n  ${a.outsideLayer.join("\n  ")}`,
    );
    const names = a.properties.map((p) => p.split(" ")[0]!);
    for (const n of names) expect(ALLOWED_TW_PROPERTIES).toContain(n);
    // Everything outside the distill layer is one of: `@layer properties;`, the @layer properties block, @property --tw-*.
    for (const o of a.outsideLayer) {
      expect(
        o === "@layer properties;" ||
          o.startsWith("@layer properties {") ||
          /^@property --tw-[\w-]+$/.test(o),
      ).toBe(true);
    }
  });

  test("allow-list guard: the analyzer rejects preflight, :root, unlayered rules and unknown @property", () => {
    const bad = analyze(
      "*,:before,:after{box-sizing:border-box}html{line-height:1.5}@layer distill{:root{--ds-bg:red}.host-card{color:red}.ds-root .x{--distill-bg:red}}@property --tw-unknown{syntax:'*';inherits:false}@layer base{a{color:red}}",
    ).violations.join("\n");
    expect(bad).toContain("outside @layer distill: *,:before,:after");
    expect(bad).toContain("outside @layer distill: html");
    expect(bad).toContain("selector uses :root/:host: :root");
    expect(bad).toContain("--ds-bg declared outside .ds-root");
    expect(bad).toContain("selector references foreign class .host-card");
    expect(bad).toContain("--distill-bg must only be read");
    expect(bad).toContain("@property --tw-unknown is not in the allow-list");
    expect(bad).toContain("rule outside @layer distill: @layer base");
  });

  test("the analyzer rejects a --tw-* that could reach a host's element", () => {
    const of = (selector: string) =>
      analyze(`@layer distill{${selector}{--tw-border-style:solid}}`).violations;
    for (const selector of [".ds-root", ".ds-root *", ".ds-root [class]", '[class*="ds:"]'])
      expect(of(selector).join()).toContain("--tw-border-style declared outside a ds: utility");
    expect(of('.ds-root [class*="ds:"]')).toEqual([]);
  });

  test("analyzer self-test: preflight rules AFTER the @layer properties block are still flagged", () => {
    const props = "@layer properties{@supports (a:b){*,:before,:after,::backdrop{--tw-x:initial}}}";
    const violations = analyze(
      `${props}*{margin:0}html{line-height:1.5}button{font:inherit}`,
    ).violations.join("\n");
    expect(violations).toContain("outside @layer distill: *");
    expect(violations).toContain("outside @layer distill: html");
    expect(violations).toContain("outside @layer distill: button");
  });

  test("analyzer self-test: nested @layer must be theme, base or utilities directly under distill", () => {
    const flagged = (src: string) =>
      analyze(src).violations.filter((x) => x.startsWith("nested @layer"));
    expect(flagged("@layer distill{@layer foo{.ds-root{color:red}}}")).toEqual([
      "nested @layer foo inside @layer distill",
    ]);
    expect(flagged("@layer distill{@layer foo,base;}")).toEqual([
      "nested @layer foo inside @layer distill",
    ]);
    expect(flagged("@layer distill.theme{@layer base{.ds-root{color:red}}}")).toEqual([
      "nested @layer base inside @layer distill.theme",
    ]);
    expect(
      flagged(
        "@layer distill{@layer theme{.ds-root{color:red}}@layer base{.ds-root{color:red}}@layer utilities{.ds-root{color:red}}}",
      ),
    ).toEqual([]);
  });

  test("(5) variable chain: default, shadcn, dark and dark+shadcn define the full list", () => {
    const a = analyze(css);

    const light = findRule(a, [".ds-root"]);
    const shadcn = findRule(a, [`.ds-root[data-ds-theme="shadcn"]${NO_SCHEME}`]);
    const dark = findRule(a, DARK_SELECTORS);
    const darkShadcn = findRule(a, DARK_SHADCN_SELECTORS);
    expect(light.index).toBeLessThan(shadcn.index);
    expect(shadcn.index).toBeLessThan(dark.index);
    expect(dark.index).toBeLessThan(darkShadcn.index); // equal specificity ties are won by source order

    for (const block of [light, dark]) {
      for (const x of VARS) {
        expect(norm(block.decls.get(`--ds-${x}`) ?? "")).toStartWith(`var(--distill-${x},`);
      }
    }
    for (const block of [shadcn, darkShadcn]) {
      const defined = [...block.decls.keys()].filter((k) => k.startsWith("--ds-")).sort();
      // The dark+shadcn block has no series lines: `--ds-preset-N` switches with the scheme and the host's
      // own `--chart-N` switches itself, so the light shadcn block's series lines already follow the dark host.
      const series = block === shadcn ? [1, 2, 3, 4, 5].map((n) => `--ds-series-${n}`) : [];
      expect(defined).toEqual([...Object.keys(SHADCN).map((x) => `--ds-${x}`), ...series].sort());
      for (const [x, name] of Object.entries(SHADCN)) {
        expect(norm(block.decls.get(`--ds-${x}`) ?? "")).toStartWith(
          `var(--distill-${x},var(--${name},`,
        );
      }
      // positive / warning / info / font-sans have no shadcn source (default only): not redefined here.
      for (const x of ["positive", "warning", "info", "font-sans"])
        expect(block.decls.has(`--ds-${x}`)).toBe(false);
    }
    // Dark really differs from light.
    expect(light.decls.get("--ds-bg")).not.toBe(dark.decls.get("--ds-bg"));
    expect(light.decls.get("--ds-fg")).not.toBe(dark.decls.get("--ds-fg"));
  });

  test("nothing references host variables except the shadcn mapping, and only under data-ds-theme=shadcn", () => {
    const a = analyze(css);
    for (const [name, selectors] of a.varRefs) {
      if (/^--(ds|distill|tw)-/.test(name)) continue;
      const shadcnName = name.slice(2);
      expect(SHADCN_NAMES.has(shadcnName)).toBe(true);
      for (const s of selectors) expect(norm(s)).toContain("[data-ds-theme=shadcn]");
    }
  });

  test("root element sets base typography and box-sizing only for itself and its descendants", () => {
    const a = analyze(css);
    const base = a.rules.find(
      (r) =>
        r.selectors.length === 1 && r.selectors[0] === ".ds-root" && r.decls.has("font-family"),
    );
    expect(base).toBeDefined();
    expect(base!.decls.get("color")).toBe("var(--ds-fg)");
    expect(base!.decls.get("font-family")).toBe("var(--ds-font-sans)");
    expect(base!.decls.has("line-height")).toBe(true);
    expect(base!.decls.get("box-sizing")).toBe("border-box");
    const star = a.rules.find((r) => r.selectors.some((s) => s.startsWith(".ds-root *")));
    expect(star).toBeDefined();
    expect(star!.decls.get("box-sizing")).toBe("border-box");
  });

  test("default colours are readable (WCAG AA 4.5:1 text, 3:1 focus ring) in light and dark", () => {
    const a = analyze(css);
    const rows: string[] = [];
    for (const [scheme, block] of [
      ["light", findRule(a, [".ds-root"])],
      ["dark", findRule(a, DARK_SELECTORS)],
    ] as const) {
      const c = (x: string) => defaultOf(block.decls.get(`--ds-${x}`)!);
      const pairs: [string, string, string, number][] = [
        ["fg", "bg", "text", 4.5],
        ["card-fg", "card", "text", 4.5],
        ["muted-fg", "bg", "text", 4.5],
        ["muted-fg", "muted", "text", 4.5],
        ["primary-fg", "primary", "text", 4.5],
        ["positive", "card", "text", 4.5],
        ["negative", "card", "text", 4.5],
        ["warning", "card", "text", 4.5],
        ["info", "card", "text", 4.5],
        ["ring", "bg", "ring", 3],
        ["ring", "card", "ring", 3],
      ];
      for (const [f, b, kind, min] of pairs) {
        const ratio = contrast(c(f), c(b));
        rows.push(`${scheme}  ${f} on ${b} (${kind})  ${ratio.toFixed(2)}`);
        expect(ratio).toBeGreaterThanOrEqual(min);
      }
      // neutral look: light scheme is a light background with dark text, dark scheme the reverse
      const lumBg = luminance(parseColour(c("bg")));
      const lumFg = luminance(parseColour(c("fg")));
      if (scheme === "light") expect(lumBg).toBeGreaterThan(lumFg);
      else expect(lumBg).toBeLessThan(lumFg);
    }
    console.log(`contrast ratios:\n  ${rows.join("\n  ")}`);
  });

  // S22 (docs/design/v1/m8.md 3.5): the pairs the test above and the preset tests do not cover. The print tree
  // pins the light values (the print tests below), so light is the printed answer too.
  test("S22: notes, links, sentiment, focus ring and field borders keep their ratio in light and dark", () => {
    const a = analyze(css);
    const failed: string[] = [];
    const rows: string[] = [];
    for (const [scheme, block] of [
      ["light", findRule(a, [".ds-root"])],
      ["dark", findRule(a, DARK_SELECTORS)],
    ] as const) {
      const c = (x: string) => defaultOf(block.decls.get(`--ds-${x}`)!);
      const pairs: [string, string, number][] = [
        ["muted-fg", "card", 4.5], // M3 notes and sources, axis text
        ["primary", "bg", 4.5], // link text
        ["primary", "card", 4.5],
        ["positive", "bg", 4.5],
        ["negative", "bg", 4.5],
        ["fg", "muted", 4.5],
        ["ring", "muted", 3],
        ["muted-fg", "bg", 3], // the edge of a text field or a select
        ["muted-fg", "card", 3],
      ];
      for (const [f, b, min] of pairs) {
        const ratio = contrast(c(f), c(b));
        rows.push(`${scheme}  ${f} on ${b}  ${ratio.toFixed(2)} (>= ${min})`);
        if (ratio < min) failed.push(rows.at(-1)!);
      }
    }
    console.log(`S22 ratios:\n  ${rows.join("\n  ")}`);
    expect(failed).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Print stylesheet (T2.2, ADR 0003): `@page distill-a4`, colour adjust, light theme, gated host hiding,
// normal-flow layout from the geometry, break rules. Text assertions on the built CSS; the real layout is
// checked in e2e/tests/stage2-print-css.spec.ts.
// ---------------------------------------------------------------------------

interface PrintRule {
  /** `layer:distill.base`, `media:print`, ... from the outside in. */
  context: string[];
  /** Normalised selectors (`@page distill-a4` for a page block). */
  selectors: string[];
  /** Normalised declaration values, `!important` kept at the end. */
  decls: Map<string, string>;
}

function flatRules(nodes: Node[], context: string[] = [], out: PrintRule[] = []): PrintRule[] {
  for (const n of nodes) {
    if (n.kind === "rule") {
      const decls = new Map<string, string>();
      for (const d of n.body) if (d.kind === "decl") decls.set(d.prop, norm(d.value));
      out.push({ context, selectors: splitTopLevel(n.selector, ",").map(norm), decls });
      flatRules(
        n.body.filter((c) => c.kind !== "decl"),
        context,
        out,
      );
    } else if (n.kind === "at" && n.body) {
      if (n.name === "page") {
        const decls = new Map<string, string>();
        for (const d of n.body) if (d.kind === "decl") decls.set(d.prop, norm(d.value));
        out.push({ context: [...context, "page"], selectors: [`@page ${n.prelude}`], decls });
      } else
        flatRules(
          n.body,
          [...context, n.name === "layer" ? `layer:${n.prelude}` : `${n.name}:${norm(n.prelude)}`],
          out,
        );
    }
  }
  return out;
}

const PRINT_ROOT = ".ds-root[data-distill-target=print]";
const important = (v: string | undefined) => v?.endsWith("!important") ?? false;
const bare = (v: string | undefined) => (v ?? "").replace(/!important$/, "");

describe("print stylesheet (T2.2)", () => {
  const rules = () => flatRules(parse(css));
  const inPrint = (r: PrintRule) => r.context.includes("media:print");

  test("@page distill-a4 is A4 from the geometry; there is no unnamed @page (the host's pages are untouched)", () => {
    const pages = rules().filter((r) => r.selectors[0]!.startsWith("@page"));
    expect(pages.map((p) => p.selectors[0])).toEqual([`@page ${PAGE.name}`]);
    const page = pages[0]!;
    expect(page.context.some((c) => c.startsWith("layer:distill"))).toBe(true);
    expect(page.decls.get("size")).toBe(`${PAGE.widthMm}mm${PAGE.heightMm}mm`);
    expect(page.decls.get("margin")).toBe(`${PAGE.marginMm}mm`);
  });

  test("the Distill print root takes the named page, exact colours, a light scheme and the content width", () => {
    const root = rules().filter((r) => inPrint(r) && r.selectors.includes(PRINT_ROOT));
    const decl = (prop: string) => root.map((r) => r.decls.get(prop)).find((v) => v !== undefined);
    expect(decl("print-color-adjust")).toBe("exact");
    expect(decl("color-scheme")).toBe("light!important");
    // At most 210mm - 2 x 12mm (the content width the print charts use, CONTENT_WIDTH_PX), but never wider than the
    // box the host gives it on the Ctrl+P path: `width: auto` + `max-width`, not a fixed width.
    expect(decl("width")).toBe("auto");
    expect(decl("max-width")).toBe(`${PAGE.widthMm - PAGE.marginMm * 2}mm`);
  });

  test("the named page is applied only on the marker path: every rule that declares `page` is gated by html[data-distill-printing] (Ctrl+P prints on the host's page)", () => {
    const withPage = rules().filter(
      (r) => r.decls.has("page") && !r.selectors[0]!.startsWith("@page"),
    );
    expect(
      withPage.length,
      "the print root takes the named page on the marker path",
    ).toBeGreaterThan(0);
    for (const r of withPage) {
      expect(inPrint(r)).toBe(true);
      expect(r.decls.get("page")).toBe(PAGE.name);
      for (const s of r.selectors) {
        expect(
          s.startsWith("html[data-distill-printing]"),
          `selector declaring page is not marker-gated: ${s}`,
        ).toBe(true);
        expect(s.endsWith(PRINT_ROOT), `selector declaring page targets the print root: ${s}`).toBe(
          true,
        );
      }
    }
  });

  test("light theme under print: every --ds-* variable is the default light value, !important, no host variable", () => {
    const all = rules();
    const light = all.find(
      (r) =>
        r.selectors.length === 1 &&
        r.selectors[0] === ".ds-root" &&
        r.decls.has("--ds-bg") &&
        !inPrint(r),
    )!;
    const print = all.filter(
      (r) => inPrint(r) && r.selectors.includes(PRINT_ROOT) && r.decls.has("--ds-bg"),
    );
    expect(print.length).toBe(1);
    for (const x of VARS) {
      const value = print[0]!.decls.get(`--ds-${x}`);
      expect(important(value), `--ds-${x} is !important (beats the dark and shadcn blocks)`).toBe(
        true,
      );
      expect(bare(value), `--ds-${x} equals the light default`).toBe(light.decls.get(`--ds-${x}`)!);
      expect(bare(value)).not.toMatch(
        /var\(--(background|foreground|card|muted|border|primary|ring|destructive|chart-\d|radius)/,
      );
    }
  });

  test("everything that hides host UI is gated by html[data-distill-printing], inside @media print, with !important", () => {
    const all = rules();
    const hides = (r: PrintRule) =>
      ["display", "visibility"].some((p) => ["none", "hidden"].includes(bare(r.decls.get(p))));
    const ours = all.filter(
      (r) => hides(r) && r.selectors.some((s) => s.includes("data-distill-printing")),
    );
    expect(ours.length).toBeGreaterThan(0);
    for (const r of ours) {
      expect(inPrint(r)).toBe(true);
      expect(r.selectors.every((s) => s.startsWith("html[data-distill-printing]"))).toBe(true);
      expect(important(r.decls.get("display"))).toBe(true);
    }
    // Ctrl+P (no marker) keeps the host: under @media print every selector is gated or under the Distill root.
    for (const r of all.filter(inPrint)) {
      for (const s of r.selectors) {
        expect(
          s.startsWith("html[data-distill-printing]") || s.startsWith(".ds-root"),
          `selector not gated and not under .ds-root: ${s}`,
        ).toBe(true);
      }
    }
  });

  test("the hiding keeps the print roots, their ancestors and the print portal", () => {
    const hide = rules().find(
      (r) =>
        inPrint(r) &&
        bare(r.decls.get("display")) === "none" &&
        r.selectors.some((s) => s.startsWith("html[data-distill-printing]body")),
    )!;
    const sel = hide.selectors[0]!;
    expect(sel).toContain(`:not(${PRINT_ROOT})`);
    expect(sel).toContain(`:not(:has(${PRINT_ROOT}`);
    expect(sel).toContain(`:not(${PRINT_ROOT}*)`);
    expect(sel).toContain("[data-distill-print-portal]");
  });

  test("a print root outside the portal is hidden while the portal exists (no double print); alone it is kept", () => {
    const gate = "html[data-distill-printing]:has([data-distill-print-portal])";
    // The optimiser may group this selector with the other hide rule (same declarations): look at the selector itself.
    const dup = rules().filter((r) => inPrint(r) && r.selectors.some((s) => s.startsWith(gate)));
    expect(dup.length, "one rule hides the non-portal print roots").toBe(1);
    const rule = dup[0]!;
    expect(rule.selectors.filter((s) => s.startsWith(gate))).toEqual([
      `${gate}${PRINT_ROOT}:not([data-distill-print-portal]*)`,
    ]);
    expect(rule.context.some((c) => c.startsWith("layer:distill"))).toBe(true);
    expect(bare(rule.decls.get("display"))).toBe("none");
    expect(important(rule.decls.get("display"))).toBe(true);
    // No other rule may hide a print root without the portal gate (a lone `target="print"` must still print).
    for (const r of rules().filter((x) => inPrint(x) && bare(x.decls.get("display")) === "none")) {
      for (const s of r.selectors) {
        if (s.endsWith(PRINT_ROOT) || s.endsWith(`${PRINT_ROOT}:not([data-distill-print-portal]*)`))
          expect(s).toContain(":has([data-distill-print-portal])");
      }
    }
  });

  test("the offscreen print portal is put back into normal flow (overrides the inline style with !important)", () => {
    const portal = rules().find(
      (r) =>
        inPrint(r) &&
        r.selectors.some(
          (s) =>
            s.endsWith("[data-distill-print-portal]") &&
            s.startsWith("html[data-distill-printing]") &&
            !s.includes(":not"),
        ),
    )!;
    expect(portal).toBeDefined();
    for (const p of ["position", "left", "top", "width", "height", "overflow"])
      expect(important(portal.decls.get(p)), `${p} is !important`).toBe(true);
    expect(bare(portal.decls.get("position"))).toBe("static");
    for (const p of ["left", "top", "width", "height"])
      expect(bare(portal.decls.get(p))).toBe("auto");
    // the portal is a zero-size clipped box on screen: unclipped in print, or the PDF would be empty
    expect(bare(portal.decls.get("overflow"))).toBe("visible");
  });

  test("break rules: header repeats, rows and charts stay whole, tables and markdown may split", () => {
    const print = rules().filter(inPrint);
    const decl = (selector: string, prop: string) =>
      print
        .filter((r) => r.selectors.includes(selector))
        .map((r) => r.decls.get(prop))
        .find((v) => v !== undefined);
    expect(decl(`${PRINT_ROOT}thead`, "display")).toBe("table-header-group");
    expect(decl(`${PRINT_ROOT}tr`, "break-inside")).toBe("avoid");
    expect(decl(`${PRINT_ROOT}[data-distill-chart]`, "break-inside")).toBe("avoid");
    // Cards of tables and markdown must be able to split: no blanket break rule on <section>.
    for (const r of print)
      for (const s of r.selectors)
        expect(s.endsWith("section") && r.decls.has("break-inside"), s).toBe(false);
  });

  test("the Card drops its horizontal chrome in a print tree (the fixed-width chart then fits its block)", () => {
    const card = rules().filter((r) =>
      r.selectors.some(
        (s) => s.includes("[data-distill-target=print]") && s.includes(".ds\\:in-data-"),
      ),
    );
    const props = new Map<string, string>();
    for (const r of card) for (const [k, v] of r.decls) props.set(k, v);
    const zero = (name: string) => ["0", "0px"].includes(props.get(name) ?? "");
    expect(
      zero("padding-inline") || (zero("padding-left") && zero("padding-right")),
      "no horizontal padding",
    ).toBe(true);
    expect(
      zero("border-inline-width") || (zero("border-left-width") && zero("border-right-width")),
      "no side borders",
    ).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Print partials (M3 C2b): print.css only imports styles/print/*.css, in cascade order
// ---------------------------------------------------------------------------

describe("print partials (styles/print/*.css)", () => {
  const PARTIALS = [
    "base",
    "parts",
    "chart",
    "table",
    "section",
    "edit",
    "slides",
    "preview",
    "toc",
  ] as const;
  const read = (rel: string) => readFileSync(join(PKG_DIR, "src/styles", rel), "utf8");

  test("print.css imports exactly these partials, in cascade order, and holds no rule of its own", () => {
    const src = stripComments(read("print.css"));
    expect([...src.matchAll(/@import\s+"([^"]+)";/g)].map((m) => m[1])).toEqual(
      PARTIALS.map((p) => `./print/${p}.css`),
    );
    expect(src.replace(/@import\s+"[^"]+";/g, "").trim()).toBe("");
  });

  test.each(PARTIALS)(
    "print/%s.css: nothing outside `@layer distill.base { ... }` (an empty partial is only a comment)",
    (name) => {
      const nodes = parse(read(`print/${name}.css`));
      for (const n of nodes) {
        expect(
          n.kind === "at" && n.name === "layer" && n.prelude === "distill.base" && !!n.body,
        ).toBe(true);
      }
    },
  );

  test("the rules that moved into the chart and table partials are in the built CSS, in @layer distill and @media print", () => {
    const print = flatRules(parse(css));
    const hit = (selector: string) =>
      print.find((r) => r.selectors.includes(selector) && r.context.includes("media:print"));
    for (const s of [
      `${PRINT_ROOT}thead`,
      `${PRINT_ROOT}tfoot`,
      `${PRINT_ROOT}tr`,
      `${PRINT_ROOT}[data-distill-chart]`,
      `${PRINT_ROOT}[data-distill-chart-plot]`,
    ]) {
      const rule = hit(s);
      expect(rule, s).toBeDefined();
      expect(
        rule!.context.some((c) => c.startsWith("layer:distill")),
        `${s} is inside @layer distill`,
      ).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// M3 token names (assumption A-1, design v1/m7.md 3.3): names are frozen; series and tone values are final
// ---------------------------------------------------------------------------

describe("M3 tokens (series, tone, density, block min-height)", () => {
  const all = () => flatRules(parse(css));
  const decl = (selector: string, prop: string, print = false) =>
    all()
      .filter(
        (r) =>
          r.selectors.includes(selector) &&
          r.context.includes("media:print") === print &&
          r.decls.has(prop),
      )
      .map((r) => r.decls.get(prop));
  const TONES = ["info", "success", "warning", "danger", "neutral", "emphasis"];

  test("--ds-series-1..12 are the step-3 chain (--distill-chart-N -> preset) and --ds-chart-1..5 only alias them", () => {
    for (let n = 1; n <= 12; n++)
      expect(decl(".ds-root", `--ds-series-${n}`).length, `series-${n}`).toBe(1);
    // 1-8: the host hook, then the preset of the active scheme (--ds-preset-N, re-declared by the dark block)
    for (let n = 1; n <= 8; n++) {
      expect(decl(".ds-root", `--ds-series-${n}`)).toEqual([
        `var(--distill-chart-${n},var(--ds-preset-${n}))`,
      ]);
      expect(decl(".ds-root", `--ds-preset-${n}`).length, `preset-${n}`).toBe(1);
    }
    // 9-12 repeat 1-4 (the preset has 8 colours)
    for (let n = 9; n <= 12; n++)
      expect(decl(".ds-root", `--ds-series-${n}`)).toEqual([
        `var(--distill-chart-${n},var(--ds-series-${n - 8}))`,
      ]);
    // v0.1 names: pure aliases now (A-1)
    for (let n = 1; n <= 5; n++)
      expect(decl(".ds-root", `--ds-chart-${n}`)).toEqual([`var(--ds-series-${n})`]);
    // the shadcn block reads the host's --chart-1..5 only (a host rarely has --chart-6+)
    const shadcn = `.ds-root[data-ds-theme=shadcn]${NO_SCHEME}`;
    for (let n = 1; n <= 5; n++)
      expect(decl(shadcn, `--ds-series-${n}`)).toEqual([
        `var(--distill-chart-${n},var(--chart-${n},var(--ds-preset-${n})))`,
      ]);
    for (let n = 6; n <= 12; n++) expect(decl(shadcn, `--ds-series-${n}`)).toEqual([]);
  });

  test("default preset: 8 colours per scheme keep 3:1 against the page and the card; tone text keeps 4.5:1 (design 3.1)", () => {
    const rows: string[] = [];
    const a = analyze(css);
    for (const [scheme, rule] of [
      ["light", findRule(a, [".ds-root"])],
      ["dark", findRule(a, DARK_SELECTORS)],
    ] as const) {
      const val = (prop: string) => rule.decls.get(prop)!;
      /** The default colour of a `--ds-*` token in this scheme; `var(--ds-X)` defaults resolve through the block. */
      const colour = (prop: string): string => {
        let d = val(prop).trim();
        const hook = /^var\(--distill-[a-z0-9-]+,([\s\S]*)\)$/.exec(d); // the host hook, then its default
        if (hook) d = hook[1]!.trim();
        const ref = /^var\((--ds-[a-z0-9-]+)\)$/.exec(d);
        return ref ? colour(ref[1]!) : d;
      };
      for (let n = 1; n <= 8; n++) {
        const c = val(`--ds-preset-${n}`);
        for (const surface of ["--ds-bg", "--ds-card"]) {
          const ratio = contrast(c, colour(surface));
          rows.push(`${scheme} series-${n} on ${surface} ${ratio.toFixed(2)}`);
          expect(ratio, `${scheme} preset-${n} on ${surface}`).toBeGreaterThanOrEqual(3);
        }
      }
      for (const t of TONES) {
        const ratio = contrast(colour(`--ds-tone-${t}-fg`), colour(`--ds-tone-${t}-bg`));
        rows.push(`${scheme} tone-${t} fg on bg ${ratio.toFixed(2)}`);
        expect(ratio, `${scheme} tone ${t}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    console.log(`preset and tone contrast:\n  ${rows.join("\n  ")}`);
  });

  /** sRGB `#rrggbb` of a colour as written in the stylesheet (`oklch()` or hex). */
  const hex = (colour: string): string => {
    const byte = (c: number) =>
      Math.round((c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055) * 255);
    return `#${parseColour(colour)
      .map((c) => byte(c).toString(16).padStart(2, "0"))
      .join("")}`;
  };
  const presetProp = (name: string, n: number) =>
    name === "default" ? `--ds-preset-${n}` : `--ds-preset-${name}-${n}`;

  test("the preset variables are PALETTE_PRESETS: light on the root, dark under a dark host (m7.md 3.1)", () => {
    const a = analyze(css);
    for (const [scheme, rule] of [
      ["light", findRule(a, [".ds-root"])],
      ["dark", findRule(a, DARK_SELECTORS)],
    ] as const) {
      for (const [name, preset] of Object.entries(PALETTE_PRESETS)) {
        preset[scheme].forEach((colour, i) => {
          const prop = presetProp(name, i + 1);
          expect(hex(rule.decls.get(prop) ?? ""), `${scheme} ${prop}`).toBe(colour);
        });
      }
    }
  });

  test("print and the page preview pin the light colour of every preset with !important (m7.md 3.1)", () => {
    const light = all().find(
      (r) =>
        r.selectors.length === 1 &&
        r.selectors[0] === ".ds-root" &&
        r.decls.has("--ds-bg") &&
        !r.context.includes("media:print"),
    )!;
    const pinned = all().filter(
      (r) => r.decls.has("--ds-bg") && important(r.decls.get("--ds-preset-1")),
    );
    expect(pinned.length).toBe(2); // print/base.css and print/preview.css
    for (const rule of pinned) {
      for (const [name, preset] of Object.entries(PALETTE_PRESETS)) {
        preset.light.forEach((_colour, i) => {
          const prop = presetProp(name, i + 1);
          const value = rule.decls.get(prop);
          expect(important(value), `${prop} is !important`).toBe(true);
          expect(bare(value), prop).toBe(light.decls.get(prop)!);
        });
      }
    }
  });

  // S17 (m7.md 5): the colours are fixed by the design, so a failure is reported, not corrected here.
  test("S17: every preset colour keeps 3:1 against the page and the card, light and dark", () => {
    const a = analyze(css);
    const rows: string[] = [];
    for (const [scheme, rule, designPage] of [
      ["light", findRule(a, [".ds-root"]), "#ffffff"],
      ["dark", findRule(a, DARK_SELECTORS), "#0b0d12"],
    ] as const) {
      const surfaces = {
        page: defaultOf(rule.decls.get("--ds-bg")!),
        card: defaultOf(rule.decls.get("--ds-card")!),
        "m7.md background": designPage,
      };
      for (const [name, preset] of Object.entries(PALETTE_PRESETS)) {
        for (const [surface, background] of Object.entries(surfaces)) {
          const ratios = preset[scheme].map((colour) => contrast(colour, background));
          rows.push(`${scheme} ${name} on ${surface}: min ${Math.min(...ratios).toFixed(2)}`);
          ratios.forEach((ratio, i) =>
            expect(ratio, `${scheme} ${name}-${i + 1} on ${surface}`).toBeGreaterThanOrEqual(3),
          );
        }
      }
    }
    console.log(`preset contrast (S17):\n  ${rows.join("\n  ")}`);
  });

  test("--ds-tone-<tone>-{bg,fg} exist for every tone, each overridable with --distill-tone-*", () => {
    for (const t of TONES)
      for (const part of ["bg", "fg"]) {
        const v = decl(".ds-root", `--ds-tone-${t}-${part}`);
        expect(v.length, `${t}-${part}`).toBe(1);
        expect(v[0]).toContain(`var(--distill-tone-${t}-${part},`);
      }
  });

  test("density: comfortable defaults on .ds-root, compact (0.8x, whole px) only for padding / gap", () => {
    expect(decl(".ds-root", "--ds-space-unit")).toEqual(["var(--distill-space-unit,.25rem)"]);
    expect(decl(".ds-root", "--ds-card-padding")).toEqual(["var(--distill-card-padding,1rem)"]);
    expect(decl(".ds-root", "--ds-kpi-gap")).toEqual(["calc(var(--distill-grid-gap,1rem)*.5)"]);
    expect(decl(".ds-root", "--ds-grid-gap")).toEqual(["var(--distill-grid-gap,16px)"]);
    const compact = ".ds-root[data-ds-density=compact]";
    expect(decl(compact, "--ds-card-padding")).toEqual(["var(--distill-card-padding,.75rem)"]);
    expect(decl(compact, "--ds-kpi-gap")).toEqual(["calc(var(--distill-grid-gap,.75rem)*.5)"]);
    expect(decl(compact, "--ds-grid-gap")).toEqual(["var(--distill-grid-gap,12px)"]);
  });

  test("type tokens: a host's --distill-* or the v0.6 size; no default for the three that are unset (m7.md 3.3)", () => {
    for (const [token, fallback] of [
      ["h2-size", "1.25rem"],
      ["h3-size", "1.125rem"],
      ["h4-size", "1rem"],
      ["kpi-value-size", "1.25rem"],
    ])
      expect(decl(".ds-root", `--ds-${token}`)).toEqual([`var(--distill-${token},${fallback})`]);
    for (const token of ["font-size", "line-height", "heading-line-height"])
      expect(decl(".ds-root", `--ds-${token}`)).toEqual([`var(--distill-${token})`]);
    expect(decl(".ds-root", "font-size")).toEqual(["var(--ds-font-size,revert-layer)"]);
    expect(decl(".ds-root", "line-height")).toEqual(["var(--ds-line-height,1.5)"]);
  });

  test("no --distill-* is declared, so a host's value on any ancestor reaches the library", () => {
    const declared = all().flatMap((r) =>
      [...r.decls.keys()].filter((p) => p.startsWith("--distill-")),
    );
    expect(declared).toEqual([]);
  });

  const TOKENS = [
    "--ds-space-unit",
    "--ds-card-padding",
    "--ds-grid-gap",
    "--ds-h2-size",
    "--ds-h3-size",
    "--ds-h4-size",
    "--ds-kpi-value-size",
    "--ds-font-size",
    "--ds-line-height",
    "--ds-heading-line-height",
    "--ds-kpi-gap",
  ];

  test("print: fixed values on the print tree in every medium, with no --distill-* in them", () => {
    const values = ["1mm", "3mm", "4mm", "1.25rem", "1.125rem", "1rem", "1.25rem"];
    const unset = ["initial", "initial", "initial"];
    TOKENS.forEach((token, i) =>
      expect(decl(PRINT_ROOT, token), token).toEqual([[...values, ...unset, "2mm"][i]!]),
    );
    expect(decl(PRINT_ROOT, "font-size")).toEqual(["1rem"]);
  });

  test("print: no token is declared for a screen root (Ctrl+P prints a normal .ds-root as it is, ADR 0003)", () => {
    const offenders = all()
      .filter((r) => r.context.includes("media:print") && TOKENS.some((p) => r.decls.has(p)))
      .flatMap((r) => r.selectors)
      .filter((sel) => !sel.startsWith(PRINT_ROOT));
    expect(offenders).toEqual([]);
  });

  test("slides: fixed sizes on the slide and the measure stage, with no --distill-* in them", () => {
    const rules = all().filter(
      (r) =>
        r.selectors.some((x) => x.startsWith(".ds-root:is([data-distill-slide]")) &&
        r.decls.has("--ds-grid-gap"),
    );
    expect(rules.length).toBe(1);
    const values = [".25rem", "1rem", "16px", "1.25rem", "1.125rem", "1rem", "1.25rem"];
    TOKENS.slice(0, 7).forEach((token, i) => expect(rules[0]!.decls.get(token)).toBe(values[i]!));
    expect(rules[0]!.decls.get("--ds-line-height")).toBe("initial");
    expect(rules[0]!.decls.get("--ds-heading-line-height")).toBe("initial");
    expect(rules[0]!.decls.get("--ds-font-size")).toBe("initial");
    expect(rules[0]!.decls.get("--ds-kpi-gap")).toBe(".5rem");
    // the text size is set on the slide and the stage only: a nested root inherits
    const text = all().filter(
      (r) =>
        r.selectors.some((x) => x.startsWith(".ds-root:is([data-distill-slide]")) &&
        r.decls.has("line-height"),
    );
    expect(text.length).toBe(1);
    expect(text[0]!.decls.get("font-size")).toBe("1rem");
    expect(text[0]!.decls.get("line-height")).toBe("1.5");
    for (const sel of text[0]!.selectors) expect(sel.endsWith(" .ds-root")).toBe(false);
    expect([...rules[0]!.decls.values()].join()).not.toContain("--distill-");
    for (const sel of rules[0]!.selectors) expect(sel.startsWith(".ds-root")).toBe(true);
  });

  test("print forces the LIGHT value of every colour token the dark block overrides (preset, tones), like VARS", () => {
    const rules = all();
    const light = rules.find(
      (r) =>
        r.selectors.length === 1 &&
        r.selectors[0] === ".ds-root" &&
        r.decls.has("--ds-bg") &&
        !r.context.includes("media:print"),
    )!;
    const dark = rules.find(
      (r) => r.selectors.some((x) => x.includes("dark")) && r.decls.has("--ds-tone-info-bg"),
    )!;
    const print = rules.filter(
      (r) =>
        r.context.includes("media:print") &&
        r.selectors.includes(PRINT_ROOT) &&
        r.decls.has("--ds-bg"),
    );
    expect(print.length).toBe(1);
    const names = [...dark.decls.keys()].filter((k) => /^--ds-(preset-|tone-)/.test(k));
    expect(names.length).toBeGreaterThanOrEqual(20); // 8 preset colours + 12 tone values
    for (const name of names) {
      expect(important(print[0]!.decls.get(name)), `${name} is !important in the print root`).toBe(
        true,
      );
      expect(bare(print[0]!.decls.get(name)), `${name} equals the light value`).toBe(
        light.decls.get(name)!,
      );
    }
  });

  test("print: series 1-8 follow the light preset but are NOT !important, so an inline palette still wins", () => {
    const print = all().filter(
      (r) =>
        r.context.includes("media:print") &&
        r.selectors.includes(PRINT_ROOT) &&
        r.decls.has("--ds-series-1"),
    );
    expect(print.length).toBe(1);
    for (let n = 1; n <= 8; n++) {
      const v = print[0]!.decls.get(`--ds-series-${n}`);
      expect(v, `series-${n}`).toBe(`var(--distill-chart-${n},var(--ds-preset-${n}))`);
      expect(important(v), `series-${n} must not be !important`).toBe(false);
    }
  });

  test("--ds-block-min-height defaults to 0px on .ds-root", () => {
    expect(decl(".ds-root", "--ds-block-min-height")).toEqual(["0px"]);
  });
});
