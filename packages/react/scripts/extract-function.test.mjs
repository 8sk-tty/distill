import { describe, expect, test } from "bun:test";
import { extractFunction } from "./extract-function.mjs";

const AFTER = "\nfunction after() {\n  return 1;\n}\n";
const BEFORE = "const warned = new Set();\n";

/** Each entry is exactly the text the extractor must return, surrounded by other code. */
const complete = {
  "closing brace in column 0": "function target(a) {\n  if (a) {\n    a();\n  }\n}",
  "indented closing brace": "function target(a) {\n    if (a) {\n      a();\n    }\n  }",
  "braces in strings": `function target() {\n  return ["}", '{', "\\"}"];\n}`,
  "braces in template literals":
    "function target(a) {\n  return `}\n} ${a ? `}${a}` : { b: '}' }.b} {`;\n}",
  "braces and quotes in a regex": "function target(a) {\n  return /[\"'`}]\\}/.test(a);\n}",
  "braces in comments":
    "function target() {\n  // don't stop here }\n  /* nor here\n} */\n  return 1; // }\n}",
  "braces in parameters": "function target({ a } = {}) {\n  return a;\n}",
  "minified one line": 'function target(a){for(const b of a){if(b){c("}")}}}',
};

describe("extractFunction", () => {
  for (const [label, fn] of Object.entries(complete)) {
    test(label, () => {
      expect(extractFunction(BEFORE + fn + AFTER, "target")).toBe(fn);
    });
  }

  test("minified output with more code on the same line", () => {
    const fn = "function target(a){return{b:a}}";
    expect(extractFunction(`var x={};${fn}var y={z:1};export{target};`, "target")).toBe(fn);
  });

  test("missing function fails", () => {
    expect(() => extractFunction("function other() {}", "target")).toThrow(
      "function target is not in the source",
    );
  });

  test("a function that never closes fails", () => {
    expect(() => extractFunction('function target() {\n  return "}";\n', "target")).toThrow(
      "no complete function target",
    );
  });
});
