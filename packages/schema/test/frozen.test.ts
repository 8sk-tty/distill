// What this package published at v1.0.0 may only grow (m10.md 3.1). The baselines in __snapshots__ are plain
// files, written by `freeze:capture` only: `bun test -u` does not touch them. A failure here names what a 1.x
// release must not change.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  compareDefaults,
  compareJsonSchema,
  compareObserved,
  compareParsed,
  compareTypes,
  missingNames,
} from "./frozen/additive.ts";
import {
  inputs,
  isLimit,
  observe,
  parsedResults,
  REPO,
  surface,
  validator,
  type FrozenDocuments,
  type SchemaBaseline,
} from "./frozen/surface.ts";

const json = (path: string) => JSON.parse(readFileSync(join(REPO, path), "utf8"));
const snapshots = "packages/schema/test/__snapshots__/frozen-v1.0.0";
const base: SchemaBaseline = json(`${snapshots}.json`);
const frozen: FrozenDocuments = json(`${snapshots}.documents.json`);
const all = inputs(frozen.documents, frozen.cases);
const now = surface(all);

describe("frozen at v1.0.0: the schema package", () => {
  test("v1.json accepts every document v1.0.0.json accepts", () => {
    expect(compareJsonSchema(json("schema/v1.0.0.json"), json("schema/v1.json"))).toEqual([]);
  });

  test("the documents that were valid are still valid", () => {
    const validate = validator(json("schema/v1.json"));
    expect(frozen.valid.length).toBeGreaterThan(100);
    expect(frozen.valid.filter((name) => !validate(frozen.documents[name]))).toEqual([]);
  });

  /** The codes of a `DiagnosticCode` union stored in a baseline. */
  const codes = (types: SchemaBaseline["types"]): string[] => {
    const shape = types.DiagnosticCode;
    if (!shape || !("union" in shape)) throw new Error("DiagnosticCode is not a union");
    return shape.union.map((literal) => JSON.parse(literal) as string);
  };

  test("diagnostic codes keep their class and severity in both modes", () => {
    const found = observe(all);
    expect(compareObserved(base.observed, found, new Set(codes(base.types)))).toEqual([]);
  });

  test("every diagnostic code is reported by a frozen document in both modes", () => {
    for (const mode of ["tolerant", "strict"] as const) {
      const seen = new Set(Object.values(base.observed).flatMap((doc) => Object.keys(doc[mode])));
      expect(codes(base.types).filter((code) => !seen.has(code))).toEqual([]);
    }
  });

  test("tolerant parsing still keeps what it kept of every frozen document", () => {
    const stored = Object.entries(all).map(([name, input]) => [
      name,
      Object.hasOwn(frozen.parsed, name) ? frozen.parsed[name] : input.document,
    ]);
    expect(compareParsed(Object.fromEntries(stored), parsedResults(all))).toEqual([]);
  });

  test("the schema URL, the package entries and the export names are all there", () => {
    expect(now.id).toBe(base.id);
    expect(missingNames("package entry", base.subpaths, now.subpaths)).toEqual([]);
    expect(missingNames("export", base.exports, now.exports)).toEqual([]);
  });

  test("every exported type, and what exported functions take and return, are still compatible", () => {
    expect(compareTypes(base.types, now.types, "")).toEqual([]);
  });

  test("the insight output schema accepts what it accepted", () => {
    expect(compareJsonSchema(base.insightSchema, now.insightSchema)).toEqual([]);
  });

  test("the exported values exist at run time", async () => {
    const values = Object.keys(await import("../src/index.ts"));
    const listed = now.exports.filter((n) => n.startsWith("value ")).map((n) => n.slice(6));
    expect(values.sort()).toEqual(listed.sort());
  });

  test("defaults are the same and no limit is lower", () => {
    expect(compareDefaults(base.defaults, now.defaults, isLimit)).toEqual([]);
  });
});
