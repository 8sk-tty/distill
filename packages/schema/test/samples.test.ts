import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { safeParseDocument, type DiagnosticCode } from "../src/index.ts";
import { isPending, withoutPending } from "../../../samples/pending.ts";

// Shared samples (assumption A3): clean → no diagnostics; compat → expected parser diagnostics;
// reserved → the listed parser diagnostics, none by default (the renderer warns, ADR 0002 C).
const ROOT = join(import.meta.dir, "../../../samples");
const all = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8")) as {
  clean: Record<string, { pending?: boolean }>;
  compat: Record<
    string,
    { parser: DiagnosticCode[]; rendererVersion?: string; parserWithVersion?: DiagnosticCode[] }
  >;
  reserved: Record<string, { parser?: DiagnosticCode[] }>;
};
const manifest = withoutPending(all);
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
  for (const [name, e] of Object.entries(manifest.reserved)) {
    test(`reserved/${name}: v1, expected parser diagnostics`, () => {
      const r = safeParseDocument(load("reserved", name));
      expect(r.success).toBe(true);
      expect(codes(r)).toEqual([...(e.parser ?? [])].sort());
    });
  }
});

describe("pending samples", () => {
  test("a pending entry is skipped in every category; the rest stay", () => {
    const input: Record<string, Record<string, object>> = {
      clean: { ready: { resolvers: ["orders"] }, early: { pending: true } },
      compat: { early: { pending: true, parser: [] } },
      props: { flagOff: { pending: false } },
    };
    expect(withoutPending(input)).toEqual({
      clean: { ready: { resolvers: ["orders"] } },
      compat: {},
      props: { flagOff: { pending: false } },
    });
    expect(isPending(input, "clean/early")).toBe(true);
    expect(isPending(input, "clean/ready")).toBe(false);
    expect(isPending(input, "clean/not-listed")).toBe(false);
    expect(isPending(input, "nowhere/early")).toBe(false);
  });

  const pending = Object.keys(all.clean).filter((name) => all.clean[name]?.pending);

  test("the loops above see none of the pending samples", () => {
    for (const name of pending) expect(Object.keys(manifest.clean)).not.toContain(name);
  });

  // The schema already covers them, so they must not rot while the renderer catches up.
  for (const name of pending) {
    test(`clean/${name} (pending): already valid in strict mode`, () => {
      expect(safeParseDocument(load("clean", name), { strict: true }).diagnostics).toEqual([]);
    });
  }
});
