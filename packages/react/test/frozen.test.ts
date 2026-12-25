// What this package published at v1.0.0 may only grow (m10.md 3.1). The baseline in __snapshots__ is a plain
// file, written by `freeze:capture` only: `bun test -u` does not touch it. A failure here names what a 1.x
// release must not change.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  applyDecisions,
  compareDefaults,
  compareTypes,
  missingNames,
} from "../../schema/test/frozen/additive.ts";
import { PROPS, surface, type ReactBaseline } from "./frozen/surface.ts";

const base: ReactBaseline = JSON.parse(
  readFileSync(join(import.meta.dir, "__snapshots__/frozen-v1.0.0.json"), "utf8"),
);
const decisions = JSON.parse(
  readFileSync(join(import.meta.dir, "__snapshots__/frozen-v1.0.0.decisions.json"), "utf8"),
);
const now = surface();

describe("frozen at v1.0.0: the react package", () => {
  test("the package entries and the export names are all there", () => {
    expect(missingNames("package entry", base.subpaths, now.subpaths)).toEqual([]);
    expect(missingNames("export", base.exports, now.exports)).toEqual([]);
  });

  test("the exported values exist at run time", async () => {
    const values = Object.keys(await import("../src/index.ts"));
    const listed = now.exports.filter((n) => n.startsWith("value ")).map((n) => n.slice(6));
    expect(values.sort()).toEqual(listed.sort());
  });

  test("Renderer props and the types they refer to keep their members, types and required state", () => {
    expect(Object.keys(base.types[PROPS] ?? {})).not.toEqual([]);
    expect(applyDecisions(compareTypes(base.types, now.types, PROPS), decisions)).toEqual([]);
  });

  test("Renderer diagnostic codes, message keys and CSS variables are all there", () => {
    expect(base.rendererCodes.length).toBeGreaterThan(30);
    expect(missingNames("Renderer diagnostic code", base.rendererCodes, now.rendererCodes)).toEqual(
      [],
    );
    expect(missingNames("message key", base.messageKeys, now.messageKeys)).toEqual([]);
    expect(missingNames("CSS variable", base.cssVariables, now.cssVariables)).toEqual([]);
  });

  test("defaults are the same", () => {
    expect(compareDefaults(base.defaults, now.defaults)).toEqual([]);
  });
});
