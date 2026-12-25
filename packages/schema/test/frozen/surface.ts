// What the schema package publishes today, in the form the frozen baseline stores it.
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { z } from "zod";
import {
  DEFAULT_LIMITS,
  defineSchemaBlock,
  insightJsonSchema,
  type BlockNode,
  safeParseDocument,
  SCHEMA_URL,
} from "../../src/index.ts";
import { DEFAULT_PRINT_MAX_ROWS, REF_PAGE_SIZE } from "../../src/page-size.ts";
import { DEFAULT_REPEAT_MAX } from "../../src/repeat.ts";
import { DEFAULT_TIME_ZONE } from "../../src/time-zone.ts";
import { type Observed, type TypeShape, unworded } from "./additive.ts";
import type { Case } from "./cases.ts";
import { byCodeUnit, emitDeclarations, exportNames, typeClosure } from "./source.ts";

export const REPO = join(import.meta.dir, "../../../..");
const PACKAGE = join(REPO, "packages/schema");

export type SchemaBaseline = {
  id: string;
  subpaths: string[];
  exports: string[];
  types: Record<string, TypeShape>;
  /** The LLM output schema of insights, which v1.json does not cover. */
  insightSchema: object;
  observed: Observed;
  defaults: Record<string, unknown>;
};

/**
 * The documents the baseline froze: those of the repository (with the names of those the published JSON Schema
 * accepted then) and the cases of cases.ts. `parsed` holds the tolerant parse results that are not the input.
 */
export type FrozenDocuments = {
  valid: string[];
  documents: Record<string, unknown>;
  cases: Record<string, Case>;
  parsed: Record<string, unknown>;
};

/** The custom block the test documents use. */
const funnel = defineSchemaBlock({
  name: "funnel",
  props: z.strictObject({
    steps: z.array(z.strictObject({ label: z.string(), value: z.number() })).min(1),
  }),
});

/** The documents and the cases as one set, each with the options it is parsed with. */
export function inputs(
  documents: Record<string, unknown>,
  cases: Record<string, Case>,
): Record<string, Case> {
  const plain = Object.entries(documents).map(([name, document]) => [name, { document }]);
  return { ...Object.fromEntries(plain), ...cases };
}

const parse = ({ document, options }: Case, strict: boolean) =>
  safeParseDocument(document, { strict, blocks: [funnel], ...options });

export function observe(all: Record<string, Case>): Observed {
  const run = (input: Case, strict: boolean) => {
    const found: Record<string, string[]> = {};
    for (const d of parse(input, strict).diagnostics) {
      const pair = `${d.category}/${d.severity}`;
      const pairs = (found[d.code] ??= []);
      if (!pairs.includes(pair)) pairs.push(pair);
    }
    return found;
  };
  return Object.fromEntries(
    Object.entries(all).map(([name, input]) => [
      name,
      { tolerant: run(input, false), strict: run(input, true) },
    ]),
  );
}

/** A parsed block tree written the way a document writes it, so that an unchanged document equals its input. */
function written(node: BlockNode): unknown {
  if (node.status !== "ok") return node;
  const { children } = node;
  const block = node.block as unknown as Record<string, unknown>;
  return children.length > 0 || "children" in block
    ? { ...block, children: children.map(written) }
    : block;
}

/** The tolerant parse result of each input, as far as a renderer reads it, without message wording. */
export function parsedResults(all: Record<string, Case>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(all).map(([name, input]) => {
      const result = parse(input, false);
      if (!result.success) return [name, { success: false }];
      const { document, rendererSatisfied } = result;
      const datasets = Object.fromEntries(
        Object.entries(document.datasets).map(([key, entry]) => [
          key,
          entry.status === "ok" ? entry.dataset : entry,
        ]),
      );
      const out = { ...document, datasets, root: written(document.root) };
      const plain = rendererSatisfied ? out : { ...out, rendererSatisfied };
      return [name, unworded(JSON.parse(JSON.stringify(plain)))];
    }),
  );
}

/** A validator of a published JSON Schema (ajv is a devDependency of this package). */
export function validator(schema: object): (document: unknown) => boolean {
  const module = createRequire(join(PACKAGE, "package.json"))("ajv/dist/2020.js");
  const Ajv = module.default ?? module;
  return new Ajv({ strict: false, validateFormats: false }).compile(schema);
}

export const listEntries = (path: string) => readdirSync(path, { withFileTypes: true });

/** The samples and the test documents of this repository. */
export function corpus(list = listEntries): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const root of ["samples", "packages/schema/test/fixtures"]) {
    for (const dir of list(join(REPO, root)).sort((a, b) => byCodeUnit(a.name, b.name))) {
      if (!dir.isDirectory()) continue;
      for (const file of readdirSync(join(REPO, root, dir.name)).sort(byCodeUnit)) {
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

/** Every exported type and value, and the types of this package their signatures name. */
function publicTypes(exports: string[]): Record<string, TypeShape> {
  const emitted = emitDeclarations(["packages/schema/tsconfig.surface.json"]);
  try {
    return typeClosure(emitted.at(join(PACKAGE, "src/index.ts")), exports, {});
  } finally {
    emitted.remove();
  }
}

export function surface(all: Record<string, Case>): SchemaBaseline {
  const manifest = JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8"));
  const exports = exportNames(readFileSync(join(PACKAGE, "src/index.ts"), "utf8"));
  return {
    id: SCHEMA_URL,
    subpaths: Object.keys(manifest.exports).sort(),
    exports,
    types: publicTypes(exports),
    insightSchema: insightJsonSchema(),
    observed: observe(all),
    defaults: defaults(),
  };
}
