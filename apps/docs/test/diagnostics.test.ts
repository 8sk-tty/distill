// The severities and categories on the diagnostics page, checked against the parser's own tables
// (read from its source: they are not exported), against what the parser reports for the schema
// package's fixtures, and against the severities written in the Renderer's source.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { safeParseDocument, type Diagnostic } from "@8sk-tty/distill-schema";
import { CASES } from "../../../packages/schema/test/frozen/cases.ts";
import { funnelBlock } from "../../../packages/schema/test/helpers.ts";
import {
  CATEGORY_LABELS,
  DIAGNOSTICS,
  SEVERITY_LABELS,
  type DiagnosticRow,
} from "../src/data/diagnostics.ts";

const ROOT = join(import.meta.dir, "../../..");
const parser = readFileSync(join(ROOT, "packages/schema/src/parse.ts"), "utf8");
const rows = DIAGNOSTICS as Record<string, DiagnosticRow>;

const quoted = (text: string) => [...text.matchAll(/"([a-z_]+)"/g)].map((m) => m[1] as string);

function codeSet(name: string): Set<string> {
  const match = parser.match(new RegExp(`const ${name} = new Set<\\w+>\\(\\[([\\s\\S]*?)\\]\\)`));
  if (!match) throw new Error(`${name} not found in parse.ts`);
  return new Set(quoted(match[1] as string));
}

function union(source: string, name: string): string[] {
  const body = source.replace(/\/\/.*$/gm, "").match(new RegExp(`type ${name} =([^;]*);`));
  if (!body) throw new Error(`${name} not found`);
  return quoted(body[1] as string);
}

const SEMANTIC = codeSet("SEMANTIC_CODES");
const FORWARD = codeSet("FORWARD_CODES");
const PARSER_CODES = union(parser, "DiagnosticCode");

/**
 * Codes the parser reports in another way than its two tables say. Each is proven below with a
 * document.
 */
const OVERRIDDEN: Record<string, Pick<DiagnosticRow, "category" | "tolerant" | "strict">> = {
  dataset_invalid: { category: "both", tolerant: ["error", "warning"], strict: ["error"] },
  dataset_unusable: { category: "semantic", tolerant: ["error", "warning"], strict: ["error"] },
  column_not_found: { category: "semantic", tolerant: ["error", "warning"], strict: ["error"] },
  filter_default_invalid: { category: "both", tolerant: ["warning"], strict: ["error"] },
  format_combination: {
    category: "semantic",
    tolerant: ["warning"],
    strict: ["error", "warning"],
  },
  claim_unverifiable: { category: "semantic", tolerant: ["warning"], strict: ["warning"] },
  charts_over_recommended: { category: "semantic", tolerant: ["warning"], strict: ["warning"] },
  chart_points_over_recommended: {
    category: "semantic",
    tolerant: ["warning"],
    strict: ["warning"],
  },
  table_cells_over_recommended: {
    category: "semantic",
    tolerant: ["warning"],
    strict: ["warning"],
  },
  blocks_over_recommended: { category: "semantic", tolerant: ["warning"], strict: ["warning"] },
  data_cells_over_recommended: { category: "semantic", tolerant: ["warning"], strict: ["warning"] },
  diagnostics_truncated: {
    category: "semantic",
    tolerant: ["error", "warning"],
    strict: ["error", "warning"],
  },
};

describe("parser codes", () => {
  test("the page lists exactly the parser's codes as the parser's", () => {
    const listed = Object.keys(rows).filter((code) => rows[code]?.from === "parser");
    expect(listed.sort()).toEqual([...PARSER_CODES].sort());
  });

  for (const code of PARSER_CODES) {
    test(`${code} has the severity and category of the parser's tables`, () => {
      const { category, tolerant, strict } = rows[code] as DiagnosticRow;
      expect({ category, tolerant, strict }).toEqual(
        OVERRIDDEN[code] ?? {
          category: SEMANTIC.has(code) ? "semantic" : "structural",
          tolerant: [FORWARD.has(code) ? "warning" : "error"],
          strict: ["error"],
        },
      );
    });
  }
});

/** What the parser said must be one of the things the row says. */
function expectListed(diagnostics: readonly Diagnostic[], strict: boolean) {
  for (const d of diagnostics) {
    const row = rows[d.code] as DiagnosticRow;
    expect(strict ? row.strict : row.tolerant, `${d.code} severity`).toContain(d.severity);
    if (row.category !== "both") expect(d.category, `${d.code} category`).toBe(row.category);
  }
}

describe("what the parser really reports", () => {
  const fixtures = join(ROOT, "packages/schema/test/fixtures");
  for (const dir of ["valid", "invalid", "semantic"]) {
    for (const name of readdirSync(join(fixtures, dir)).filter((f) => f.endsWith(".json"))) {
      test(`${dir}/${name}`, () => {
        const input: unknown = JSON.parse(readFileSync(join(fixtures, dir, name), "utf8"));
        for (const strict of [false, true]) {
          const result = safeParseDocument(input, { strict, blocks: [funnelBlock] });
          expectListed(result.diagnostics, strict);
        }
      });
    }
  }
});

describe("the overridden codes, each with a document", () => {
  const column = { key: "a", type: "number" };
  const inline = { type: "inline", columns: [column], rows: [{ a: 1 }] };
  const table = (props: object = {}) => ({ id: "t", type: "table", dataset: "d", props });
  const doc = (datasets: object, child: object) => ({
    version: "1",
    meta: { title: "t" },
    datasets,
    root: { id: "g", type: "grid", children: [child] },
  });
  const severities = (input: unknown, code: string, strict: boolean) => {
    const result = safeParseDocument(input, { strict });
    expectListed(result.diagnostics, strict);
    return [...new Set(result.diagnostics.filter((d) => d.code === code).map((d) => d.severity))];
  };
  const claim = { text: "a", dataset: "d", where: { a: 1 }, field: "a", value: 1 };
  const insight = { id: "i", type: "insight", props: { summary: "s", claims: [claim] } };
  const chart = {
    id: "c",
    type: "chart",
    dataset: "d",
    props: { chartType: "bar", x: "z", series: [{ field: "a" }] },
  };
  const unit = { ...column, format: { style: "unit", unit: "parsec" } };
  const ref = { type: "ref", sourceKey: "k", columns: [column] };

  const cases: [name: string, code: string, input: unknown, strict: boolean, expected: string][] = [
    [
      "a dataset of the wrong shape",
      "dataset_invalid",
      doc({ d: { type: "inline" } }, table()),
      false,
      "error",
    ],
    [
      "an invalid url dataset",
      "dataset_invalid",
      doc({ d: { type: "url" } }, table()),
      false,
      "warning",
    ],
    [
      "a block on a broken dataset",
      "dataset_unusable",
      doc({ d: { type: "inline" } }, table()),
      false,
      "error",
    ],
    [
      "a block on an unknown dataset type",
      "dataset_unusable",
      doc({ d: { type: "new" } }, table()),
      false,
      "warning",
    ],
    [
      "a column a table can do without",
      "column_not_found",
      doc({ d: inline }, table({ totalRow: { values: { z: 1 } } })),
      false,
      "warning",
    ],
    ["a column a chart needs", "column_not_found", doc({ d: inline }, chart), false, "error"],
    [
      "an unsupported unit, strict",
      "format_combination",
      doc({ d: { ...inline, columns: [unit] } }, table()),
      true,
      "warning",
    ],
    [
      "a claim on a ref dataset, strict",
      "claim_unverifiable",
      doc({ d: ref }, insight),
      true,
      "warning",
    ],
  ];
  for (const [name, code, input, strict, expected] of cases) {
    test(name, () => expect(severities(input, code, strict)).toEqual([expected]));
  }

  for (const code of Object.keys(OVERRIDDEN).filter((c) => c.endsWith("_over_recommended"))) {
    test(`${code} is a warning in both modes`, () => {
      const input = CASES["past every recommended size"]?.document;
      expect(severities(input, code, false)).toEqual(["warning"]);
      expect(severities(input, code, true)).toEqual(["warning"]);
    });
  }

  test("diagnostics_truncated takes the severity of what was left out", () => {
    // 150 missing columns in one block: more than the 100 listed for one unit and code.
    const values = Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`z${i}`, 1]));
    const input = doc({ d: inline }, table({ totalRow: { values } }));
    expect(severities(input, "diagnostics_truncated", false)).toEqual(["warning"]);
    expect(severities(input, "diagnostics_truncated", true)).toEqual(["error"]);
  });
});

describe("renderer codes", () => {
  const source = join(ROOT, "packages/react/src");
  const files = (readdirSync(source, { recursive: true }) as string[])
    .filter((f) => /\.tsx?$/.test(f) && !/(__tests__|\.test\.)/.test(f))
    .map((f) => readFileSync(join(source, f), "utf8"));
  const types = readFileSync(join(source, "types.ts"), "utf8");
  const renderer = Object.keys(rows).filter((code) => rows[code]?.from === "renderer");

  test("the page lists every code only the Renderer has", () => {
    const only = union(types, "RendererDiagnosticCode").filter((c) => !PARSER_CODES.includes(c));
    expect([...renderer].sort()).toEqual(only.sort());
  });

  test("the Renderer's errors are exactly the rows marked as errors", () => {
    const errors = new Set<string>();
    for (const text of files)
      for (const m of text.matchAll(/severity: "error"/g)) {
        const before = [...text.slice(0, m.index).matchAll(/code: "([a-z_]+)"/g)].at(-1);
        errors.add(before?.[1] as string);
      }
    const marked = renderer.filter((code) => rows[code]?.tolerant.includes("error"));
    expect(marked.sort()).toEqual([...errors].sort());
  });

  test("a Renderer code has one severity, semantic, whatever the parser's mode", () => {
    for (const code of renderer) {
      const row = rows[code] as DiagnosticRow;
      expect(row.tolerant.length, code).toBe(1);
      expect(row.strict, code).toEqual(row.tolerant);
      expect(row.category, code).toBe("semantic");
    }
  });
});

// The .astro table is not type-checked, so the labels it looks up are checked here.
test("every category and severity on the page has a label", () => {
  const all = Object.values(DIAGNOSTICS);
  expect(all.filter((r) => !CATEGORY_LABELS[r.category]).map((r) => r.category)).toEqual([]);
  expect(
    all.flatMap((r) => [...r.tolerant, ...r.strict]).filter((s) => !SEVERITY_LABELS[s]),
  ).toEqual([]);
});
