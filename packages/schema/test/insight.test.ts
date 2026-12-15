import { describe, expect, test } from "bun:test";
import { insightJsonSchema, insightSchema, safeParseDocument } from "../src/index.ts";

type JS = Record<string, any>;

// Keywords accepted by the strict structured-output modes of OpenAI and Claude.
const ALLOWED = new Set([
  "type",
  "properties",
  "required",
  "additionalProperties",
  "items",
  "anyOf",
  "description",
  "enum",
  "const",
  "$defs",
  "$ref",
]);

function walk(node: JS, visit: (n: JS) => void) {
  visit(node);
  for (const k of ["properties", "$defs"])
    if (node[k]) for (const v of Object.values(node[k])) walk(v as JS, visit);
  if (node.items) walk(node.items, visit);
  if (node.anyOf) for (const v of node.anyOf) walk(v, visit);
}

describe("insightSchema (LLM strict structured output)", () => {
  const js = insightJsonSchema();

  test("matches the frozen v0.1 shape", () => {
    expect(js).toMatchSnapshot();
  });

  // M3 adds fields to the document-side insight props only; the generator-side schema stays frozen.
  test("is byte-identical to the v0.2 output (M3 does not touch it)", () => {
    expect(JSON.stringify(js)).toBe(
      '{"type":"object","properties":{"summary":{"type":"string"},"highlights":{"anyOf":[{"type":"array","items":{"type":"object","properties":{"text":{"type":"string"}},"required":["text"],"additionalProperties":false}},{"type":"null"}]},"concerns":{"anyOf":[{"type":"array","items":{"type":"object","properties":{"text":{"type":"string"}},"required":["text"],"additionalProperties":false}},{"type":"null"}]}},"required":["summary","highlights","concerns"],"additionalProperties":false}',
    );
  });

  test("every object is closed and requires all of its properties", () => {
    let objects = 0;
    walk(js, (n) => {
      if (n.type === "object") {
        objects++;
        expect(n.additionalProperties).toBe(false);
        expect([...(n.required ?? [])].sort()).toEqual(Object.keys(n.properties ?? {}).sort());
      }
    });
    expect(objects).toBe(3); // root + highlights item + concerns item
  });

  test("uses only supported keywords", () => {
    walk(js, (n) => {
      for (const k of Object.keys(n)) expect(ALLOWED.has(k), `keyword ${k}`).toBe(true);
    });
  });

  test("null stands for an absent list", () => {
    expect(
      insightSchema.safeParse({ summary: "s", highlights: null, concerns: null }).success,
    ).toBe(true);
    expect(insightSchema.safeParse({ summary: "s" }).success).toBe(false);
  });

  test("generated output wrapped as an insight block passes document validation", () => {
    const generated = insightSchema.parse({
      summary: "売上は前月比+12.4%",
      highlights: [{ text: "MRR 最高" }],
      concerns: null,
    });
    const doc = {
      version: "1",
      meta: { title: "t" },
      root: {
        id: "root",
        type: "grid",
        children: [{ id: "ins", type: "insight", props: generated }],
      },
    };
    for (const strict of [false, true]) {
      const r = safeParseDocument(doc, { strict });
      expect(r.diagnostics).toEqual([]);
    }
  });
});
