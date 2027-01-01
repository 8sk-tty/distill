import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { safeParseDocument } from "../../../packages/schema/src/index.ts";
import { data, file, NODE_DIR, readJson, run, temp } from "./helpers.mjs";

const build = (args) => run("node", [join(NODE_DIR, "build.mjs"), ...args]);
const validate = (path) => run("node", [join(NODE_DIR, "validate.mjs"), path]);

function built() {
  const out = join(temp(), "document.json");
  const result = build(["--out", out]);
  expect(result.output).toContain("OK");
  expect(result.exitCode).toBe(0);
  return { out, document: readJson(out) };
}

/** Builds from one changed input file and expects a failure that leaves no document. */
function rejected(option, name, content) {
  const dir = temp();
  const out = join(dir, "document.json");
  const result = build([option, file(dir, name, content), "--out", out]);
  expect(result.exitCode).toBe(1);
  expect(existsSync(out)).toBe(false);
  return result.output;
}

describe("build.mjs", () => {
  test("writes a document that passes strict validation without diagnostics", () => {
    const parsed = safeParseDocument(built().document, { strict: true });
    expect(parsed.success).toBe(true);
    expect(parsed.diagnostics).toEqual([]);
  });

  test("puts the insight text of the file and its claims into the insight block", () => {
    const insight = built().document.root.children.find((block) => block.type === "insight");
    expect(insight.props.summary).toBe(JSON.parse(data("insight.json")).summary);
    expect(insight.props.claims).toHaveLength(5);
    expect(insight.props.claims[0]).toEqual({
      text: "東日本の 3 月の売上",
      dataset: "sales",
      where: { month: "2026-03-01" },
      field: "east",
      value: 1420000,
    });
  });

  test("rejects a cell that is not a number, naming its line and column", () => {
    const output = rejected("--csv", "sales.csv", data("sales.csv").replace("980000", "n/a"));
    expect(output).toContain("line 4: west is not a number");
  });

  test("lists a claim that does not match the data", () => {
    const output = rejected("--csv", "sales.csv", data("sales.csv").replace("810000", "800000"));
    expect(output).toContain("claim_mismatch");
  });

  test("rejects a row with another number of values than the header", () => {
    const output = rejected("--csv", "sales.csv", `${data("sales.csv")}2026-04-01,1,2\n`);
    expect(output).toContain("line 5");
  });

  test("rejects other columns than the expected ones", () => {
    const output = rejected("--csv", "sales.csv", data("sales.csv").replace("north", "south"));
    expect(output).toContain("month,east,west,north");
  });

  test("rejects an insight file that is not JSON", () => {
    expect(rejected("--insight", "insight.json", "{")).toContain("insight.json");
  });
});

describe("validate.mjs", () => {
  test("accepts a valid document", () => {
    expect(validate(built().out).exitCode).toBe(0);
  });

  test("lists the diagnostics of an invalid document and exits 1", () => {
    const { document } = built();
    document.root.children[0].unknown = true;
    delete document.meta.title;
    const result = validate(file(temp(), "broken.json", JSON.stringify(document)));
    expect(result.exitCode).toBe(1);
    expect(result.output).toContain("meta.title");
    expect(result.output).toContain("unknown");
  });

  test("prints a warning about the size and still accepts the document", () => {
    const { document } = built();
    // The chart of the sample, 31 times: one more than the recommended number.
    const { children } = document.root;
    const chart = children.find((block) => block.type === "chart");
    const others = children.filter((block) => block.type !== "chart");
    document.root.children = [
      ...others,
      ...Array.from({ length: 31 }, (_, i) => ({ ...chart, id: `chart-${i}` })),
    ];
    const result = validate(file(temp(), "large.json", JSON.stringify(document)));
    expect(result.output).toContain("warning charts_over_recommended root: ");
    expect(result.exitCode).toBe(0);
  });

  test("exits 1 on a file that is not JSON", () => {
    const result = validate(file(temp(), "broken.json", "{"));
    expect(result.exitCode).toBe(1);
    expect(result.output).toContain("broken.json");
  });
});
