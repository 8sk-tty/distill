// A custom props schema that throws takes only its own block down (m10-rc3.md 3).
import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { defineSchemaBlock, safeParseDocument } from "../src/index.ts";

const throwing = defineSchemaBlock({
  name: "boom",
  props: z.strictObject({
    n: z.number().refine((n) => {
      if (n > 1) throw new Error("host failure");
      return true;
    }),
  }),
});

const custom = (id: string, n: number) => ({ id, type: "custom", name: "boom", props: { n } });
const doc = (children: unknown[], extra: Record<string, unknown> = {}) => ({
  version: "1",
  meta: { title: "t" },
  ...extra,
  root: { id: "root", type: "grid", children },
});

describe("a props schema that throws", () => {
  for (const strict of [false, true])
    test(`only that block falls back (strict: ${strict})`, () => {
      const r = safeParseDocument(doc([custom("a", 1), custom("b", 2)]), {
        blocks: [throwing],
        strict,
      });
      if (!r.success || r.document.root.status !== "ok") throw new Error("not parsed");
      const [a, b] = r.document.root.children;
      expect(a?.status).toBe("ok");
      expect(b).toMatchObject({ status: "invalid", id: "b", reason: "block_invalid" });
      expect(r.diagnostics.map((d) => [d.code, d.severity, d.blockId])).toEqual([
        ["block_invalid", "error", "b"],
      ]);
    });

  test("as the template of a repeat, only the repeat falls back", () => {
    const repeat = {
      id: "r",
      type: "repeat",
      dataset: "d",
      props: { by: "k", template: custom("x", 2) },
    };
    const datasets = {
      d: { type: "inline", columns: [{ key: "k", type: "string" }], rows: [{ k: "v" }] },
    };
    const r = safeParseDocument(doc([custom("a", 1), repeat], { datasets }), {
      blocks: [throwing],
    });
    if (!r.success || r.document.root.status !== "ok") throw new Error("not parsed");
    expect(r.document.root.children.map((c) => c.status)).toEqual(["ok", "invalid"]);
    expect(r.document.root.children[1]).toMatchObject({ reason: "block_invalid" });
  });
});
