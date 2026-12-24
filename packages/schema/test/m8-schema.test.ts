import { describe, expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import { documentSchema, safeParseDocument, toJSONSchema, type BlockNode } from "../src/index.ts";

// M8 schema addition (m8.md §3.1): `emptyMessage` on every block.
const zod = documentSchema();
const validate = new Ajv2020({ allErrors: true, validateFormats: false }).compile(toJSONSchema());

/** Zod (strict) and Ajv must give the same answer on the structure of the document. */
function verdict(input: unknown): boolean {
  const z = zod.safeParse(input).success;
  const a = validate(input) as boolean;
  expect({ zod: z, ajv: a }).toEqual({ zod: z, ajv: z });
  return z;
}

const chart = (extra: object = {}) => ({
  id: "c",
  type: "chart",
  dataset: "d",
  props: { chartType: "bar", x: "region", series: [{ field: "sales" }] },
  ...extra,
});

function doc(children: object[]) {
  return {
    version: "1",
    meta: { title: "t" },
    datasets: {
      d: {
        type: "inline",
        columns: [
          { key: "region", type: "string" },
          { key: "sales", type: "number" },
        ],
        rows: [{ region: "east", sales: 1 }],
      },
    },
    root: { id: "root", type: "grid", children },
  };
}

function child(node: BlockNode, i: number): BlockNode {
  if (node.status !== "ok") throw new Error(node.message);
  return node.children[i]!;
}

function block(node: BlockNode): Record<string, unknown> {
  if (node.status !== "ok") throw new Error(node.message);
  return node.block as unknown as Record<string, unknown>;
}

function parse(input: unknown, strict = false) {
  const r = safeParseDocument(input, { strict });
  if (!r.success) throw new Error("fatal");
  return r;
}

const seen = (r: ReturnType<typeof parse>) =>
  r.diagnostics.map((d) => [d.code, d.severity, d.category, d.path]);

/** Where a block with `emptyMessage` can be written: a chart, a container, a repeat template. */
const PLACES: {
  place: string;
  input: (extra: object) => object;
  path: (string | number)[];
  block: (root: BlockNode) => Record<string, unknown>;
}[] = [
  {
    place: "a chart block",
    input: (extra) => doc([chart(extra)]),
    path: ["root", "children", 0],
    block: (root) => block(child(root, 0)),
  },
  {
    place: "a container",
    input: (extra) =>
      doc([{ id: "s", type: "section", title: "s", children: [chart()], ...extra }]),
    path: ["root", "children", 0],
    block: (root) => block(child(root, 0)),
  },
  {
    place: "a repeat template",
    input: (extra) => {
      const { dataset: _, ...template } = chart(extra);
      return doc([{ id: "rp", type: "repeat", dataset: "d", props: { by: "region", template } }]);
    },
    path: ["root", "children", 0, "props", "template"],
    block: (root) =>
      (block(child(root, 0)).props as { template: Record<string, unknown> }).template,
  },
];

describe.each(PLACES)("emptyMessage on $place", ({ input, path, block: at }) => {
  test.each(["x", "今月の対象はありません", "a".repeat(200), "🌏".repeat(200)])(
    "accepts %j",
    (emptyMessage) => {
      const written = input({ emptyMessage });
      expect(verdict(written)).toBe(true);
      for (const strict of [false, true]) {
        const r = parse(written, strict);
        expect(r.diagnostics).toEqual([]);
        expect(at(r.document.root).emptyMessage).toBe(emptyMessage);
      }
    },
  );

  test.each<[string, unknown]>([
    ["empty", ""],
    ["201 characters", "a".repeat(201)],
    ["201 emoji", "🌏".repeat(201)],
    ["a number", 1],
    ["null", null],
    ["two lines", "a\nb"],
  ])("%s is dropped as field_dropped and the block stays", (_name, emptyMessage) => {
    const written = input({ emptyMessage });
    expect(verdict(written)).toBe(false);
    const r = parse(written);
    expect(seen(r)).toEqual([
      ["field_dropped", "warning", "structural", [...path, "emptyMessage"]],
    ]);
    expect(at(r.document.root)).not.toHaveProperty("emptyMessage");
  });

  test("strict mode does not repair", () => {
    const r = parse(input({ emptyMessage: "a".repeat(201) }), true);
    expect(r.diagnostics.map((d) => d.severity)).toEqual(["error"]);
  });
});
