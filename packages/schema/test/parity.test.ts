import { describe, expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import { documentSchema, toJSONSchema } from "../src/index.ts";
import { funnelBlock, listFixtures, loadFixture } from "./helpers.ts";

// ADR 0002 A-10: structural validation only. Strict Zod and the published JSON Schema must agree on every fixture.
const blocks = [funnelBlock];
const zodStrict = documentSchema({ blocks });
const ajv = new Ajv2020({ allErrors: true, validateFormats: false });
const validate = ajv.compile(toJSONSchema({ blocks }));

describe("Zod (strict) and Ajv agree", () => {
  const cases = [
    ...listFixtures("valid").map((n) => ["valid", n, true] as const),
    ...listFixtures("semantic").map((n) => ["semantic", n, true] as const),
    ...listFixtures("invalid").map((n) => ["invalid", n, false] as const),
  ];
  for (const [cat, name, expected] of cases) {
    test(
      `${cat}/${name}: ${expected ? "accepted" : "rejected"} by both`,
      () => {
        const input = loadFixture(cat, name);
        const z = zodStrict.safeParse(input).success;
        const a = validate(input) as boolean;
        expect({ zod: z, ajv: a }).toEqual({ zod: expected, ajv: expected });
        // The depth-6 document takes much longer than the rest and can pass the default 5 s under load.
      },
      name.startsWith("nesting-depth-6") ? 30_000 : undefined,
    );
  }

  test("an unregistered custom block name is rejected by both when blocks are registered", () => {
    const doc = {
      version: "1",
      meta: { title: "t" },
      root: {
        id: "root",
        type: "grid",
        children: [{ id: "c", type: "custom", name: "nope", props: {} }],
      },
    };
    expect(zodStrict.safeParse(doc).success).toBe(false);
    expect(validate(doc)).toBe(false);
  });

  test("without registered blocks, any custom block name is accepted by both", () => {
    const doc = {
      version: "1",
      meta: { title: "t" },
      root: {
        id: "root",
        type: "grid",
        children: [{ id: "c", type: "custom", name: "anything", props: { a: 1 } }],
      },
    };
    expect(documentSchema().safeParse(doc).success).toBe(true);
    expect(new Ajv2020({ validateFormats: false }).compile(toJSONSchema())(doc)).toBe(true);
  });
});
