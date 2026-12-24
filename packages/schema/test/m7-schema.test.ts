import { describe, expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import {
  documentSchema,
  safeParseDocument,
  toJSONSchema,
  type BlockNode,
  type PalettePreset,
  type DiagnosticCode,
} from "../src/index.ts";

// M7 schema additions (m7.md §3.1, §3.2, §4 and §6): two palette preset names and the chart
// decorations `dataLabels`, `legend` and `grid`.
const zod = documentSchema();
const validate = new Ajv2020({ allErrors: true, validateFormats: false }).compile(toJSONSchema());

/** Zod (strict) and Ajv must give the same answer on the structure of the document. */
function verdict(input: unknown): boolean {
  const z = zod.safeParse(input).success;
  const a = validate(input) as boolean;
  expect({ zod: z, ajv: a }).toEqual({ zod: z, ajv: z });
  return z;
}

const DATA = {
  type: "inline",
  columns: [
    { key: "region", type: "string" },
    { key: "sales", type: "number" },
  ],
  rows: [{ region: "east", sales: 1 }],
};

const chart = (props: object = {}) => ({
  id: "c",
  type: "chart",
  dataset: "d",
  props: { chartType: "bar", x: "region", series: [{ field: "sales" }], ...props },
});

function doc(children: object[], extra: object = {}) {
  return {
    version: "1",
    meta: { title: "t" },
    datasets: { d: DATA },
    ...extra,
    root: { id: "root", type: "grid", children },
  };
}

function child(node: BlockNode, i: number): BlockNode {
  if (node.status !== "ok") throw new Error(node.message);
  return node.children[i]!;
}

function blockProps(node: BlockNode): Record<string, unknown> {
  if (node.status !== "ok") throw new Error(node.message);
  return (node.block as { props?: unknown }).props as Record<string, unknown>;
}

/** The three places a chart can be written in: a block, a repeat's template, a slide. */
const PLACES: {
  place: string;
  input: (props: object) => object;
  path: (string | number)[];
  props: (root: BlockNode) => Record<string, unknown>;
}[] = [
  {
    place: "a chart block",
    input: (props) => doc([chart(props)]),
    path: ["root", "children", 0, "props"],
    props: (root) => blockProps(child(root, 0)),
  },
  {
    place: "a repeat template",
    input: (props) => {
      const { dataset: _, ...template } = chart(props);
      return doc([{ id: "rp", type: "repeat", dataset: "d", props: { by: "region", template } }]);
    },
    path: ["root", "children", 0, "props", "template", "props"],
    props: (root) =>
      (blockProps(child(root, 0)).template as { props: Record<string, unknown> }).props,
  },
  {
    place: "a slide",
    input: (props) => doc([{ id: "s", type: "section", title: "s", children: [chart(props)] }]),
    path: ["root", "children", 0, "children", 0, "props"],
    props: (root) => blockProps(child(child(root, 0), 0)),
  },
];

function parse(input: unknown, strict = false) {
  const r = safeParseDocument(input, { strict });
  if (!r.success) throw new Error("fatal");
  return r;
}

const seen = (r: ReturnType<typeof parse>) =>
  r.diagnostics.map((d) => [d.code, d.severity, d.category, d.path]);

describe("theme.palette presets", () => {
  test.each<PalettePreset>(["default", "colorblind", "grayscale"])("%s is accepted", (palette) => {
    const input = doc([], { theme: { palette } });
    expect(verdict(input)).toBe(true);
    for (const strict of [false, true]) {
      const r = parse(input, strict);
      expect(r.diagnostics).toEqual([]);
      expect(r.document.theme).toEqual({ palette });
    }
  });

  test("an unknown name is unknown_value and costs only theme.palette", () => {
    const input = doc([chart()], { theme: { palette: "neon", colorScheme: "dark" } });
    expect(verdict(input)).toBe(false);
    for (const [strict, severity] of [
      [false, "warning"],
      [true, "error"],
    ] as const) {
      const r = parse(input, strict);
      expect(seen(r)).toEqual([["unknown_value", severity, "structural", ["theme", "palette"]]]);
      expect(r.document.theme).toEqual({ colorScheme: "dark" });
      expect(child(r.document.root, 0).status).toBe("ok");
    }
  });
});

describe.each(PLACES)("chart decorations in $place", ({ input, path, props }) => {
  test.each([
    { dataLabels: true },
    { dataLabels: false },
    { legend: "auto" },
    { legend: "top" },
    { legend: "bottom" },
    { legend: "none" },
    { grid: "horizontal" },
    { grid: "both" },
    { grid: "none" },
  ])("accepts %o", (option) => {
    const written = input(option);
    expect(verdict(written)).toBe(true);
    for (const strict of [false, true]) {
      const r = parse(written, strict);
      expect(r.diagnostics).toEqual([]);
      expect(props(r.document.root)).toMatchObject(option);
    }
  });

  test("the schema fills in no default", () => {
    const r = parse(input({}), true);
    for (const key of ["dataLabels", "legend", "grid"])
      expect(props(r.document.root)).not.toHaveProperty(key);
  });

  test.each([
    ["legend", "left", "unknown_value"],
    ["grid", "vertical", "unknown_value"],
    ["dataLabels", "yes", "field_dropped"],
    ["legend", 1, "field_dropped"],
    ["grid", true, "field_dropped"],
  ])("%s: %p is %s and costs only that field", (key, value, expected) => {
    const code = expected as DiagnosticCode;
    const all = { dataLabels: true, legend: "top", grid: "both" };
    const written = input({ ...all, [key]: value });
    expect(verdict(written)).toBe(false);
    const r = parse(written);
    expect(seen(r)).toEqual([[code, "warning", "structural", [...path, key]]]);
    const kept: Record<string, unknown> = { ...all };
    delete kept[key];
    expect(props(r.document.root)).toMatchObject(kept);
    expect(props(r.document.root)).not.toHaveProperty(key);
  });

  test("strict mode does not repair", () => {
    const r = parse(input({ legend: "left" }), true);
    expect(r.diagnostics.map((d) => d.severity)).toEqual(["error"]);
  });
});

test.each(["pie", "donut", "funnel"])("grid on a %s chart is ignored without a word", (type) => {
  const input = doc([chart({ chartType: type, grid: "both" })]);
  expect(parse(input, true).diagnostics).toEqual([]);
});
