import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { data, file, NODE_DIR, PYTHON_DIR, readJson, run, temp } from "./helpers.mjs";

function python(args) {
  // Not skipped: without python3 the Python sample is unchecked.
  if (!Bun.which("python3")) {
    throw new Error("python3 was not found on PATH; it is needed to test examples/batch-python");
  }
  return run("python3", [join(PYTHON_DIR, "build.py"), ...args]);
}

describe("batch-python/build.py", () => {
  test("writes the same document as the Node sample", () => {
    const dir = temp();
    const fromNode = join(dir, "node.json");
    const fromPython = join(dir, "python.json");
    expect(run("node", [join(NODE_DIR, "build.mjs"), "--out", fromNode]).exitCode).toBe(0);
    const result = python(["--out", fromPython]);
    expect(result.output).toContain("OK");
    expect(result.exitCode).toBe(0);
    expect(readJson(fromPython)).toEqual(readJson(fromNode));
  });

  test.each([
    ["a cell that is not a number", "980000", "n/a", "line 4: west is not a number"],
    ["a claim that does not match the data", "810000", "800000", "claim_mismatch"],
    ["other columns than the expected ones", "north", "south", "month,east,west,north"],
  ])("exits 1 and leaves no document on %s", (_, from, to, expected) => {
    const dir = temp();
    const out = join(dir, "document.json");
    const csv = file(dir, "sales.csv", data("sales.csv").replace(from, to));
    const result = python(["--csv", csv, "--out", out]);
    expect(result.output).toContain(expected);
    expect(result.exitCode).toBe(1);
    expect(existsSync(out)).toBe(false);
  });
});
