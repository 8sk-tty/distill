import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { analyze, validate } from "../src/analyze.ts";

// The diagnostics panel runs `analyze` then `validate`. An M3 sample (callout, image, divider and the new
// display options) must not come out as an unknown block or key; the only thing the panel may say about a
// document that needs 0.3.0 is that the running renderer is older (renderer_too_old, until the version moves).
const SAMPLES = join(import.meta.dir, "../../../samples/clean");
const M3 = [
  "m3-parts",
  "m3-charts",
  "m3-tables",
  "m3-collapse-report",
  "m3-rtl-ar",
  "m3-insight-edit",
];

function diagnosticsOf(text: string, strict: boolean) {
  const analysis = analyze(text);
  if (!analysis.ok) throw new Error("the sample is not valid JSON");
  return validate(analysis, strict).map((d) => d.diagnostic);
}

describe("playground analysis of the M3 samples", () => {
  for (const name of M3) {
    test(`${name}: no unknown block, key or value; at most renderer_too_old`, () => {
      const text = readFileSync(join(SAMPLES, `${name}.json`), "utf8");
      for (const strict of [false, true]) {
        const rest = diagnosticsOf(text, strict).filter((d) => d.code !== "renderer_too_old");
        expect(rest).toEqual([]);
      }
    });
  }

  test("a callout, an image and a divider are not reported as unknown blocks", () => {
    const text = JSON.stringify({
      version: "1",
      minRenderer: "0.3.0",
      meta: { title: "t" },
      root: {
        id: "root",
        type: "grid",
        children: [
          { id: "c", type: "callout", props: { body: "text" } },
          { id: "i", type: "image", props: { src: "data:image/png;base64,AAAA", alt: "" } },
          { id: "d", type: "divider" },
        ],
      },
    });
    const codes = diagnosticsOf(text, true).map((d) => d.code);
    expect(codes).not.toContain("unknown_block_type");
    expect(codes.filter((c) => c !== "renderer_too_old")).toEqual([]);
  });

  test("a block kind that does not exist is still reported", () => {
    const text = JSON.stringify({
      version: "1",
      meta: { title: "t" },
      root: { id: "root", type: "grid", children: [{ id: "x", type: "no_such_block" }] },
    });
    expect(diagnosticsOf(text, false).map((d) => d.code)).toContain("unknown_block_type");
  });
});
