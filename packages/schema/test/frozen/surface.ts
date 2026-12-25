// What the schema package publishes today, in the form the frozen baseline stores it.
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { z } from "zod";
import {
  DEFAULT_LIMITS,
  defineSchemaBlock,
  safeParseDocument,
  SCHEMA_URL,
} from "../../src/index.ts";
import { DEFAULT_PRINT_MAX_ROWS, REF_PAGE_SIZE } from "../../src/page-size.ts";
import { DEFAULT_REPEAT_MAX } from "../../src/repeat.ts";
import { DEFAULT_TIME_ZONE } from "../../src/time-zone.ts";
import type { DiagnosticRule, Observed } from "./additive.ts";
import { exportNames, read } from "./source.ts";

export const REPO = join(import.meta.dir, "../../../..");
const PACKAGE = join(REPO, "packages/schema");

export type SchemaBaseline = {
  id: string;
  subpaths: string[];
  exports: string[];
  diagnostics: Record<string, DiagnosticRule>;
  observed: Observed;
  defaults: Record<string, unknown>;
};

/** The documents the baseline froze, with the names of those the published JSON Schema accepted then. */
export type FrozenDocuments = { valid: string[]; documents: Record<string, unknown> };

function stringSet(text: string, name: string): Set<string> {
  const block = new RegExp(`const ${name} = new Set<DiagnosticCode>\\(\\[([^\\]]*)\\]`).exec(text);
  if (!block) throw new Error(`parse.ts: ${name} not found`);
  return new Set([...block[1]!.matchAll(/"(\w+)"/g)].map((m) => m[1]!));
}

/** Class and severity of every `DiagnosticCode`, from the tables `report()` of parse.ts reads. */
export function diagnosticRules(): Record<string, DiagnosticRule> {
  const text = read(join(PACKAGE, "src/parse.ts"));
  const union = /export type DiagnosticCode\s*=([^;]*);/.exec(text);
  if (!union) throw new Error("parse.ts: DiagnosticCode not found");
  const semantic = stringSet(text, "SEMANTIC_CODES");
  const forward = stringSet(text, "FORWARD_CODES");
  return Object.fromEntries(
    [...union[1]!.matchAll(/"(\w+)"/g)].map(([, code = ""]) => [
      code,
      {
        category: semantic.has(code) ? "semantic" : "structural",
        tolerant: forward.has(code) ? "warning" : "error",
        strict: "error",
      },
    ]),
  );
}

/** The custom block the test documents use. */
const funnel = defineSchemaBlock({
  name: "funnel",
  props: z.strictObject({
    steps: z.array(z.strictObject({ label: z.string(), value: z.number() })).min(1),
  }),
});

export function observe(documents: Record<string, unknown>): Observed {
  const run = (document: unknown, strict: boolean) => {
    const found: Record<string, string[]> = {};
    const result = safeParseDocument(document, { strict, blocks: [funnel] });
    for (const d of result.diagnostics) {
      const pair = `${d.category}/${d.severity}`;
      const pairs = (found[d.code] ??= []);
      if (!pairs.includes(pair)) pairs.push(pair);
    }
    return found;
  };
  return Object.fromEntries(
    Object.entries(documents).map(([name, document]) => [
      name,
      { tolerant: run(document, false), strict: run(document, true) },
    ]),
  );
}

/** A validator of a published JSON Schema (ajv is a devDependency of this package). */
export function validator(schema: object): (document: unknown) => boolean {
  const module = createRequire(join(PACKAGE, "package.json"))("ajv/dist/2020.js");
  const Ajv = module.default ?? module;
  return new Ajv({ strict: false, validateFormats: false }).compile(schema);
}

/** The samples and the test documents of this repository. */
export function corpus(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const root of ["samples", "packages/schema/test/fixtures"]) {
    for (const dir of readdirSync(join(REPO, root), { withFileTypes: true })) {
      if (!dir.isDirectory()) continue;
      for (const file of readdirSync(join(REPO, root, dir.name)).sort()) {
        if (!file.endsWith(".json")) continue;
        const json = JSON.parse(readFileSync(join(REPO, root, dir.name, file), "utf8"));
        if (json && typeof json === "object" && "version" in json)
          out[`${root}/${dir.name}/${file}`] = json;
      }
    }
  }
  return out;
}

/** The defaults a document gets from the schema package; `limits.*` may grow. */
export function defaults(): Record<string, unknown> {
  return {
    ...Object.fromEntries(Object.entries(DEFAULT_LIMITS).map(([k, v]) => [`limits.${k}`, v])),
    "repeat.props.max": DEFAULT_REPEAT_MAX,
    "report print maxRows": DEFAULT_PRINT_MAX_ROWS,
    "ref page size": REF_PAGE_SIZE,
    "meta.timezone": DEFAULT_TIME_ZONE,
  };
}

export const isLimit = (name: string): boolean => name.startsWith("limits.");

export function surface(documents: Record<string, unknown>): SchemaBaseline {
  const manifest = JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8"));
  return {
    id: SCHEMA_URL,
    subpaths: Object.keys(manifest.exports).sort(),
    exports: exportNames(readFileSync(join(PACKAGE, "src/index.ts"), "utf8")),
    diagnostics: diagnosticRules(),
    observed: observe(documents),
    defaults: defaults(),
  };
}
