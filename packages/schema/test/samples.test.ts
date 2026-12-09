import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { safeParseDocument, type DiagnosticCode } from "../src/index.ts";

// Shared samples (assumption A3): clean → no diagnostics; compat → expected parser diagnostics;
// reserved → valid v1 with no parser diagnostics (the renderer warns, ADR 0002 C).
const ROOT = join(import.meta.dir, "../../../samples");
const manifest = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8")) as {
  clean: Record<string, unknown>;
  compat: Record<
    string,
    { parser: DiagnosticCode[]; rendererVersion?: string; parserWithVersion?: DiagnosticCode[] }
  >;
  reserved: Record<string, unknown>;
};
const load = (cat: string, name: string) =>
  JSON.parse(readFileSync(join(ROOT, cat, `${name}.json`), "utf8"));
const codes = (r: ReturnType<typeof safeParseDocument>) =>
  [...new Set(r.diagnostics.map((d) => d.code))].sort();

describe("samples", () => {
  for (const name of Object.keys(manifest.clean)) {
    test(`clean/${name}: no diagnostics (tolerant and strict)`, () => {
      for (const strict of [false, true])
        expect(safeParseDocument(load("clean", name), { strict }).diagnostics).toEqual([]);
    });
  }
  for (const [name, e] of Object.entries(manifest.compat)) {
    test(`compat/${name}: expected parser diagnostics`, () => {
      const r = safeParseDocument(load("compat", name));
      expect(r.success).toBe(true);
      expect(codes(r)).toEqual([...e.parser].sort());
      if (e.rendererVersion) {
        expect(
          codes(safeParseDocument(load("compat", name), { rendererVersion: e.rendererVersion })),
        ).toEqual([...(e.parserWithVersion ?? [])].sort());
      }
    });
  }
  for (const name of Object.keys(manifest.reserved)) {
    test(`reserved/${name}: valid v1, no parser diagnostics`, () => {
      expect(safeParseDocument(load("reserved", name)).diagnostics).toEqual([]);
    });
  }
});
