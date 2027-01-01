// The CLI is always spawned from source with `--conditions=distill-source`: `pnpm test` runs before
// `pnpm build`, so nothing here may load `@8sk-tty/distill-schema` by name (its dist may not exist).
import { afterAll, describe, expect, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compareSemver, safeParseDocument, type Diagnostic } from "../../schema/src/index.ts";
import manifest from "../../../samples/manifest.json";
import { withoutPending } from "../../../samples/pending.ts";
import pkg from "../package.json";

const CLI = join(import.meta.dirname, "../src/bin.ts");
const SAMPLES = join(import.meta.dirname, "../../../samples");
const fixture = (name: string) => join(import.meta.dirname, "fixtures", `${name}.json`);
const sample = (id: string) => join(SAMPLES, `${id}.json`);

const temp = mkdtempSync(join(tmpdir(), "distill-cli-test-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));

function distill(args: string[], stdin?: string) {
  const run = Bun.spawnSync([process.execPath, "--conditions=distill-source", CLI, ...args], {
    stdin: stdin === undefined ? "ignore" : Buffer.from(stdin),
  });
  return { exitCode: run.exitCode, stdout: run.stdout.toString(), stderr: run.stderr.toString() };
}

interface FileResult {
  file: string;
  valid: boolean;
  diagnostics: Diagnostic[];
  unchecked: Diagnostic[];
  advisories: { code: string; message: string; recommended: string; features: string[] }[];
  error?: { code: string; message: string };
}

function validateJson(args: string[], stdin?: string) {
  const run = distill(["validate", "--json", ...args], stdin);
  const { results } = JSON.parse(run.stdout) as { results: FileResult[] };
  return { exitCode: run.exitCode, results, first: results[0] as FileResult };
}

const doc = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    version: "1",
    meta: { title: "t" },
    root: {
      id: "root",
      type: "grid",
      children: [{ id: "a", type: "markdown", props: { content: "ok" } }],
    },
    ...extra,
  });

describe("usage errors exit 2", () => {
  const file = fixture("custom-block");
  test.each([
    ["no command", []],
    ["unknown command", ["check", file]],
    ["no files", ["validate"]],
    ["unknown flag", ["validate", "--nope", file]],
    ["--renderer-version without a value", ["validate", file, "--renderer-version"]],
    ["--renderer-version that is not semver", ["validate", "--renderer-version", "0.2", file]],
  ])("%s", (_name, args) => {
    const run = distill(args);
    expect(run.stderr).toContain("Usage: distill validate");
    expect(run.stdout).toBe("");
    expect(run.exitCode).toBe(2);
  });
});

describe("--help and --version", () => {
  test.each([[["--help"]], [["-h"]], [["validate", "--help"]], [["validate", "-h", "a.json"]]])(
    "%p prints the usage to stdout and exits 0",
    (args) => {
      const run = distill(args);
      expect(run.stdout).toStartWith("Usage: distill validate");
      for (const flag of ["--tolerant", "--json", "--renderer-version", "--help", "--version"])
        expect(run.stdout).toContain(flag);
      expect(run.stderr).toBe("");
      expect(run.exitCode).toBe(0);
    },
  );

  test.each([[["--version"]], [["-v"]]])("%p prints only the version and exits 0", (args) => {
    expect(distill(args)).toEqual({ exitCode: 0, stdout: `${pkg.version}\n`, stderr: "" });
  });
});

describe("a document over a recommended size", () => {
  const charts = (n: number) =>
    JSON.stringify({
      version: "1",
      meta: { title: "t" },
      datasets: {
        d: { type: "inline", columns: [{ key: "a", type: "number" }], rows: [{ a: 1 }] },
      },
      root: {
        id: "root",
        type: "grid",
        children: Array.from({ length: n }, (_, i) => ({
          id: `c${i}`,
          type: "chart",
          dataset: "d",
          props: { x: "a", chartType: "line", series: [{ field: "a" }] },
        })),
      },
    });

  test.each([[[]], [["--tolerant"]]])("is valid and exits 0, with a warning (%p)", (flags) => {
    const run = distill(["validate", ...flags, "-"], charts(31));
    expect(run.stdout).toContain("charts_over_recommended");
    expect(run.stdout).toContain("warning");
    expect(run.stdout).not.toContain("error");
    expect(run.exitCode).toBe(0);
    expect(distill(["validate", ...flags, "-"], charts(30)).stdout).not.toContain("recommended");
  });
});

describe("clean samples", () => {
  // Pending samples are skipped: they are written ahead of the feature (M3 ones need minRenderer 0.3.0, and the CLI
  // runs as its own version), so they exit 1 with renderer_too_old. Their strict parse is checked in the schema tests.
  test.each(Object.keys(withoutPending(manifest).clean))("clean/%s exits 0", (name) => {
    const run = distill(["validate", sample(`clean/${name}`)]);
    expect(run.stdout).toContain(": OK");
    expect(run.exitCode).toBe(0);
  });
});

describe("invalid input", () => {
  test("an invalid document exits 1 and prints where the problems are", () => {
    const run = distill(["validate", fixture("invalid")]);
    expect(run.stdout).toContain(": INVALID");
    expect(run.stdout).toMatch(/error +root\.children\[2\]\.dataset +dataset_missing/);
    expect(run.stdout).toMatch(/error +root\.children\[3\] +block_envelope_invalid/);
    expect(run.exitCode).toBe(1);
  });

  test("a fatal error is reported against the whole document", () => {
    const run = distill(["validate", "-"], "[]");
    expect(run.stdout).toMatch(/error +\(document\) +document_not_object/);
    expect(run.exitCode).toBe(1);
  });

  test("content that is not JSON exits 1", () => {
    const file = join(temp, "not-json.txt");
    writeFileSync(file, "{ not json");
    const text = distill(["validate", file]);
    expect(text.stdout).toContain("not valid JSON");
    expect(text.exitCode).toBe(1);

    const json = validateJson([file]);
    expect(json.first).toMatchObject({ valid: false, error: { code: "invalid_json" } });
    expect(json.first.diagnostics).toEqual([]);
    expect(json.exitCode).toBe(1);
  });

  test.each([
    ["a missing file", join(temp, "missing.json")],
    ["a directory", temp],
  ])("%s cannot be read and exits 2", (_name, file) => {
    const text = distill(["validate", file]);
    expect(text.stderr).toContain("cannot read");
    expect(text.stderr).toContain(file);
    expect(text.exitCode).toBe(2);

    const json = validateJson([file]);
    expect(json.first).toMatchObject({ file, valid: false, error: { code: "unreadable_file" } });
    expect(json.exitCode).toBe(2);
  });
});

describe("several files", () => {
  const valid = sample("clean/kpi-dashboard");
  const invalid = fixture("invalid");
  const missing = join(temp, "missing.json");

  test("one invalid file makes the exit code 1", () => {
    const run = validateJson([invalid, valid]);
    expect(run.results.map((r) => [r.file, r.valid])).toEqual([
      [invalid, false],
      [valid, true],
    ]);
    expect(run.exitCode).toBe(1);
  });

  test("all files are processed and the worst exit code wins", () => {
    const run = validateJson([missing, invalid, valid]);
    expect(run.results.map((r) => [r.file, r.valid])).toEqual([
      [missing, false],
      [invalid, false],
      [valid, true],
    ]);
    expect(run.exitCode).toBe(2);
  });
});

describe("stdin", () => {
  test("`-` reads a valid document", () => {
    const run = validateJson(["-"], doc());
    expect(run.first).toMatchObject({ file: "-", valid: true });
    expect(run.exitCode).toBe(0);
  });

  test("`-` reads an invalid document", () => {
    const run = validateJson(["-"], doc({ version: "2" }));
    expect(run.first.diagnostics.map((d) => d.code)).toEqual(["unsupported_version"]);
    expect(run.exitCode).toBe(1);
  });
});

describe("a leading UTF-8 BOM", () => {
  const withBom = `\u{feff}${doc()}`;

  test("is ignored in a file", () => {
    const file = join(temp, "bom.json");
    writeFileSync(file, withBom);
    const run = validateJson([file]);
    expect(run.first).toMatchObject({ valid: true, diagnostics: [] });
    expect(run.exitCode).toBe(0);
  });

  test("is ignored on standard input", () => {
    const run = validateJson(["-"], withBom);
    expect(run.first).toMatchObject({ valid: true, diagnostics: [] });
    expect(run.exitCode).toBe(0);
  });
});

describe("an unexpected error", () => {
  test("exits 2, not 1, with a short escaped message on stderr", () => {
    // Fault injection from outside the CLI: writing the result throws.
    const preload = join(temp, "broken-stdout.js");
    writeFileSync(
      preload,
      'process.stdout.write = () => { throw new Error("boom " + String.fromCharCode(27)); };',
    );
    const run = Bun.spawnSync(
      [process.execPath, "--conditions=distill-source", "--preload", preload, CLI, "validate", "-"],
      { stdin: Buffer.from(doc()) },
    );
    expect(run.stderr.toString()).toBe("distill: unexpected error: boom \\u001b\n");
    expect(run.exitCode).toBe(2);
  });
});

// `distill validate a.json b.json | head -1`: the reader leaves, which says nothing about the files.
describe("a closed output pipe", () => {
  /** Runs `validate - …rest` with one output pipe closed before the CLI can have written to it. */
  async function withClosed(closed: "stdout" | "stderr", rest: string[]) {
    const child = spawn(process.execPath, [
      "--conditions=distill-source",
      CLI,
      "validate",
      "-",
      ...rest,
    ]);
    let other = "";
    child[closed === "stdout" ? "stderr" : "stdout"].on("data", (chunk) => (other += chunk));
    const gone = once(child[closed], "close");
    child[closed].destroy();
    await gone;
    // The CLI is still waiting for this document.
    child.stdin.end(doc());
    const [exitCode] = await once(child, "close");
    return { exitCode, other };
  }

  test("on stdout, a valid document still exits 0, quietly", async () => {
    expect(await withClosed("stdout", [])).toEqual({ exitCode: 0, other: "" });
  });

  test("on stdout, the files after it are still validated", async () => {
    expect(await withClosed("stdout", [fixture("invalid")])).toEqual({ exitCode: 1, other: "" });
    const run = await withClosed("stdout", [fixture("invalid"), join(temp, "missing.json")]);
    expect(run.other).toContain("cannot read");
    expect(run.exitCode).toBe(2);
  });

  test("on stderr, the exit code and stdout are unaffected", async () => {
    const run = await withClosed("stderr", [join(temp, "missing.json"), fixture("custom-block")]);
    expect(run.other).toContain("custom-block.json: OK");
    expect(run.exitCode).toBe(2);
  });
});

// Any other write error means the results did not get out: here, a file descriptor opened read-only.
describe("an output that cannot be written", () => {
  function withReadOnly(broken: "stdout" | "stderr", files: string[]) {
    const path = join(temp, "read-only.txt");
    writeFileSync(path, "");
    const fd = openSync(path, "r");
    try {
      return spawnSync(
        process.execPath,
        ["--conditions=distill-source", CLI, "validate", ...files],
        {
          input: doc(),
          stdio: ["pipe", broken === "stdout" ? fd : "pipe", broken === "stderr" ? fd : "pipe"],
          encoding: "utf8",
          timeout: 10_000,
        },
      );
    } finally {
      closeSync(fd);
    }
  }

  test("on stdout exits 2 and says so once on stderr", () => {
    const run = withReadOnly("stdout", ["-", fixture("custom-block")]);
    expect(run.stderr).toMatch(/^distill: cannot write to stdout: [^\n]*EBADF[^\n]*\n$/);
    expect(run.status).toBe(2);
  });

  test("on stderr exits 2", () => {
    const run = withReadOnly("stderr", [join(temp, "missing.json"), "-"]);
    expect(run.stdout).toContain("-: OK");
    expect(run.status).toBe(2);
  });
});

describe("strict and tolerant", () => {
  test("an unknown key fails by default", () => {
    const run = validateJson(["-"], doc({ extra: 1 }));
    expect(run.first.diagnostics.map((d) => [d.code, d.severity])).toEqual([
      ["unknown_key", "error"],
    ]);
    expect(run.exitCode).toBe(1);
  });

  test("--tolerant turns it into a warning", () => {
    const run = validateJson(["--tolerant", "-"], doc({ extra: 1 }));
    expect(run.first.diagnostics.map((d) => [d.code, d.severity])).toEqual([
      ["unknown_key", "warning"],
    ]);
    expect(run.first.valid).toBe(true);
    expect(run.exitCode).toBe(0);
  });

  test("a warning does not change the exit code, even in strict mode", () => {
    const run = distill(["validate", fixture("unit-warning")]);
    expect(run.stdout).toMatch(
      /warning +datasets\.distances\.columns\[0\]\.format\.unit +format_combination/,
    );
    expect(run.stdout).toContain(": OK");
    expect(run.exitCode).toBe(0);
  });
});

describe("--renderer-version", () => {
  test("defaults to the version of the CLI itself", () => {
    expect(validateJson(["-"], doc({ minRenderer: pkg.version })).exitCode).toBe(0);
    const newer = validateJson(["-"], doc({ minRenderer: "999.0.0" }));
    expect(newer.first.diagnostics.map((d) => d.code)).toEqual(["renderer_too_old"]);
    expect(newer.first.diagnostics[0]?.message).toContain(`running ${pkg.version}`);
    expect(newer.exitCode).toBe(1);
  });

  test("overrides the default", () => {
    const args = ["--renderer-version", "999.0.0", "-"];
    expect(validateJson(args, doc({ minRenderer: "999.0.0" })).exitCode).toBe(0);
  });
});

describe("custom blocks", () => {
  test.each([
    ["strict", []],
    ["tolerant", ["--tolerant"]],
  ])("an unregistered custom block is listed as unchecked and passes (%s)", (_mode, flags) => {
    const run = validateJson([...flags, fixture("custom-block")]);
    expect(run.first.diagnostics).toEqual([]);
    expect(run.first.unchecked.map((d) => [d.code, d.path])).toEqual([
      ["unknown_custom_block", ["root", "children", 1]],
    ]);
    expect(run.first.valid).toBe(true);
    expect(run.exitCode).toBe(0);
  });

  test("text output shows the notice in its own part", () => {
    const run = distill(["validate", fixture("custom-block")]);
    expect(run.stdout).toContain(": OK");
    expect(run.stdout).toMatch(/Not checked[^\n]*\n +root\.children\[1\] [^\n]*sales-gauge/);
    expect(run.stdout).not.toContain("unknown_custom_block");
    expect(run.exitCode).toBe(0);
  });

  test("an unregistered repeat template does not hide the repeat's own error", () => {
    const columns = [{ key: "region", type: "string" }];
    const template = { id: "c", type: "custom", name: "sales-gauge" };
    const input = doc({
      datasets: { d: { type: "inline", columns, rows: [] } },
      root: {
        id: "root",
        type: "grid",
        children: [{ id: "r", type: "repeat", dataset: "d", props: { by: "nope", template } }],
      },
    });
    const run = validateJson(["-"], input);
    expect(run.first.diagnostics.map((d) => d.code)).toEqual(["repeat_invalid"]);
    expect(run.first.unchecked.map((d) => d.code)).toEqual(["unknown_custom_block"]);
    expect(run.exitCode).toBe(1);
  });

  test("it does not hide a real error", () => {
    const document = JSON.parse(readFileSync(fixture("custom-block"), "utf8"));
    document.root.children.push({ id: "t", type: "table", dataset: "nope" });
    const run = validateJson(["-"], JSON.stringify(document));
    expect(run.first.diagnostics.map((d) => d.code)).toEqual(["dataset_missing"]);
    expect(run.first.unchecked).toHaveLength(1);
    expect(run.exitCode).toBe(1);
  });
});

describe("minRenderer advisory", () => {
  const features = ["report", "meta.author", "stack", "section", "page_break", "table.props.csv"];
  const required = '"minRenderer": "0.2.0" is recommended';

  test("v0.2 features without minRenderer get a warning that does not fail", () => {
    const run = validateJson([fixture("v02-features")]);
    expect(run.first.diagnostics).toEqual([]);
    expect(run.first.advisories).toHaveLength(1);
    expect(run.first.advisories[0]).toMatchObject({
      code: "min_renderer_missing",
      recommended: "0.2.0",
      features,
    });
    expect(run.first.advisories[0]?.message).toStartWith(`${required}:`);
    expect(run.first.valid).toBe(true);
    expect(run.exitCode).toBe(0);
  });

  test("text output shows it in its own part", () => {
    const run = distill(["validate", fixture("v02-features")]);
    expect(run.stdout).toMatch(/Advisory[^\n]*\n[^\n]*"minRenderer": "0\.2\.0"/);
    expect(run.stdout).toContain("section");
    expect(run.exitCode).toBe(0);
  });

  // Otherwise following the advice fails with `renderer_too_old`.
  test.each([
    ["0.1.9", ["--renderer-version", "0.1.9"]],
    ["a 0.2.0 prerelease", ["--renderer-version", "0.2.0-rc.1"]],
  ])("with %s, it also says to pass --renderer-version 0.2.0", (_name, flags) => {
    const run = validateJson([...flags, fixture("v02-features")]);
    expect(run.first.advisories[0]?.message).toContain("--renderer-version 0.2.0");
    expect(run.exitCode).toBe(0);
  });

  // A release bumps the CLI, so what the default version leads to depends on `package.json`.
  test("with the default version, it mentions the flag only while the CLI is older", () => {
    const run = validateJson([fixture("v02-features")]);
    const message = run.first.advisories[0]?.message;
    expect(message).toContain('"minRenderer": "0.2.0"');
    expect(message?.includes("--renderer-version 0.2.0")).toBe(
      compareSemver(pkg.version, "0.2.0") < 0,
    );
    expect(run.exitCode).toBe(0);
  });

  test.each([["0.2.0"], ["9.0.0"]])("with %s, it does not mention the flag", (version) => {
    const run = validateJson(["--renderer-version", version, fixture("v02-features")]);
    expect(run.first.advisories[0]?.message).toContain('"minRenderer": "0.2.0"');
    expect(run.first.advisories[0]?.message).not.toContain("--renderer-version");
  });

  const withMinRenderer = (minRenderer: unknown) => {
    const document = JSON.parse(readFileSync(fixture("v02-features"), "utf8"));
    return JSON.stringify({ ...document, minRenderer });
  };

  // The parser drops the value in both modes, but the key is there: "add it" would be wrong.
  test.each([
    ["by default", "0.2", [], 1],
    ["by default", null, [], 1],
    ["with --tolerant", "0.2", ["--tolerant"], 0],
    ["with --tolerant", null, ["--tolerant"], 0],
  ])("%s, an unreadable minRenderer (%p) is not reported as missing", (_, value, flags, exit) => {
    const run = validateJson([...flags, "-"], withMinRenderer(value));
    expect(run.first.diagnostics.map((d) => [d.code, d.path])).toEqual([
      ["field_dropped", ["minRenderer"]],
    ]);
    expect(run.first.advisories).toMatchObject([
      { code: "min_renderer_too_low", recommended: "0.2.0", features },
    ]);
    expect(run.first.advisories[0]?.message).toStartWith(
      `${required} (the declared value cannot be read):`,
    );
    expect(run.exitCode).toBe(exit);
  });

  test.each([["0.1.0"], ["0.2.0-rc.1"]])("%s is too low, and the message says so", (value) => {
    const run = validateJson(["--renderer-version", "0.1.0", "-"], withMinRenderer(value));
    expect(run.first.diagnostics.filter((d) => d.severity === "error")).toEqual(
      value === "0.1.0" ? [] : [expect.objectContaining({ code: "renderer_too_old" })],
    );
    expect(run.first.advisories).toMatchObject([
      { code: "min_renderer_too_low", recommended: "0.2.0", features },
    ]);
    const message = run.first.advisories[0]?.message;
    expect(message).toStartWith(`${required} (the declared "${value}" is lower):`);
    expect(message).toContain("--renderer-version 0.2.0");
  });

  test.each([["0.2.0"], ["1.0.0"]])("no advisory when minRenderer is %s", (value) => {
    const run = validateJson(["--renderer-version", "9.0.0", "-"], withMinRenderer(value));
    expect(run.first.diagnostics).toEqual([]);
    expect(run.first.advisories).toEqual([]);
  });

  test.each([["0.1.0"], [null]])("no advisory without v0.2 features (minRenderer %p)", (value) => {
    const run = validateJson(["--tolerant", "-"], doc({ minRenderer: value }));
    expect(run.first.valid).toBe(true);
    expect(run.first.advisories).toEqual([]);
  });

  // Of features from several versions, only the newest decides, and only it is named.
  type Extra = { props?: object; layout?: object };
  test.each<[string, string, string[], Extra]>([
    ["chart: legend", "0.7.0", ["chart.props.legend"], { props: { legend: "top" } }],
    ["a pie chart", "0.3.0", ["chart.props.chartType=pie"], { props: { chartType: "pie" } }],
    [
      "slide overrides",
      "0.4.0",
      ["block.layout.slides"],
      { layout: { slides: { template: "hero" } } },
    ],
  ])("%s: %s is recommended", (_name, recommended, features, extra) => {
    const chart = {
      id: "c",
      type: "chart",
      dataset: "d",
      layout: extra.layout ?? {},
      props: { chartType: "bar", x: "k", series: [{ field: "v" }], ...extra.props },
    };
    const document = {
      version: "1",
      meta: { title: "t", author: "a" },
      datasets: {
        d: {
          type: "inline",
          columns: [
            { key: "k", label: "k", type: "string" },
            { key: "v", label: "v", type: "number" },
          ],
          rows: [{ k: "a", v: 1 }],
        },
      },
      root: { id: "root", type: "grid", children: [chart] },
    };
    const at = (minRenderer?: string) =>
      validateJson(["-"], JSON.stringify({ ...document, minRenderer })).first;
    expect(at().advisories).toMatchObject([
      { code: "min_renderer_missing", recommended, features },
    ]);
    expect(at("0.2.0").advisories).toMatchObject([
      { code: "min_renderer_too_low", recommended, features },
    ]);
    expect(at(recommended)).toMatchObject({ valid: true, advisories: [] });
  });

  test("no advisory for a v0.1 document", () => {
    expect(validateJson([sample("clean/kpi-dashboard")]).first.advisories).toEqual([]);
  });
});

describe("text output", () => {
  test("control characters from the document do not reach the terminal", () => {
    const hostile = { id: "a", type: "\u001b[31mred\u0007\u009b\u{202e}" };
    const run = distill(
      ["validate", "-"],
      doc({ root: { id: "root", type: "grid", children: [hostile] } }),
    );
    expect(run.stdout).toContain("unknown_block_type");
    for (const raw of ["\u001b", "\u0007", "\u009b", "\u{202e}"])
      expect(run.stdout).not.toContain(raw);
  });
});

describe("commands that a CI service reads out of a log", () => {
  const type = "###[error]##vso[task.x]#1";
  const input = doc({ root: { id: "root", type: "grid", children: [{ id: "a", type }] } });

  test("text output shows them escaped", () => {
    const run = distill(["validate", "-"], input);
    expect(run.stdout).not.toContain("##");
    expect(run.stdout).toContain("\\u0023\\u0023#[error]\\u0023#vso[task.x]#1");
  });

  test("--json escapes them without changing the values", () => {
    const run = distill(["validate", "--json", "-"], input);
    expect(run.stdout).not.toContain("##");
    expect(JSON.parse(run.stdout).results[0].diagnostics[0].message).toContain(type);
  });

  test.each([["::error::x.json"], ["  ::error::x.json"]])("a file named %p", (name) => {
    writeFileSync(join(temp, name), doc());
    const run = Bun.spawnSync(
      [process.execPath, "--conditions=distill-source", CLI, "validate", name],
      { cwd: temp },
    );
    expect(run.exitCode).toBe(0);
    expect(run.stdout.toString()).toBe(`${name.replace("::", "\\u003a:")}: OK\n`);
  });
});

describe("--json output", () => {
  const raw = [
    "\u{7f}",
    "\u{9b}",
    "\u{61c}",
    "\u{200f}",
    "\u{2028}",
    "\u{2029}",
    "\u{202e}",
    "\u{2066}",
  ];
  const hostile = { id: "a", type: `x${raw.join("")}` };
  const input = doc({ root: { id: "root", type: "grid", children: [hostile] } });

  test("escapes the characters that could drive the terminal", () => {
    const run = distill(["validate", "--json", "-"], input);
    for (const c of raw) expect(run.stdout).not.toContain(c);
    expect(run.stdout).toContain("\\u202e");
    expect(run.stdout).toContain('{\n  "results": [\n');
  });

  test("still parses to the same values as safeParseDocument", () => {
    const { first } = validateJson(["-"], input);
    const parsed = safeParseDocument(JSON.parse(input), {
      strict: true,
      rendererVersion: pkg.version,
    });
    expect(first.diagnostics).toEqual(JSON.parse(JSON.stringify(parsed.diagnostics)));
    for (const c of raw) expect(first.diagnostics[0]?.message).toContain(c);
  });
});

describe("parity with safeParseDocument", () => {
  type Entry = { sample?: string };
  const ids = [
    ...new Set(
      Object.entries(manifest as Record<string, Record<string, Entry>>).flatMap(
        ([group, entries]) =>
          // A "props" entry has no file of its own; it names the sample it renders.
          Object.entries(entries).map(([name, entry]) => entry.sample ?? `${group}/${name}`),
      ),
    ),
  ];
  const files = [...ids.map(sample), fixture("custom-block"), fixture("invalid")];

  test.each([
    ["strict, default version", [], true, pkg.version],
    ["tolerant, default version", ["--tolerant"], false, pkg.version],
    ["strict, 9.0.0", ["--renderer-version", "9.0.0"], true, "9.0.0"],
    ["tolerant, 9.0.0", ["--tolerant", "--renderer-version", "9.0.0"], false, "9.0.0"],
  ])("%s", (_name, flags, strict, rendererVersion) => {
    const { results } = validateJson([...flags, ...files]);
    expect(results.map((r) => r.file)).toEqual(files);
    for (const result of results) {
      const parsed = safeParseDocument(JSON.parse(readFileSync(result.file, "utf8")), {
        strict,
        rendererVersion,
      });
      const expected = JSON.parse(JSON.stringify(parsed.diagnostics)) as Diagnostic[];
      const custom = (d: Diagnostic) => d.code === "unknown_custom_block";
      expect(result.diagnostics).toEqual(expected.filter((d) => !custom(d)));
      expect(result.unchecked).toEqual(expected.filter(custom));
      expect(result.valid).toBe(
        parsed.success && !expected.some((d) => !custom(d) && d.severity === "error"),
      );
    }
  });
});

describe("size limits, with the defaults", () => {
  const many = <T>(length: number, make: (i: number) => T) =>
    Array.from({ length }, (_, i) => make(i));
  const dataset = (columns: number, rows: unknown[]) => ({
    type: "inline",
    columns: many(columns, (i) => ({ key: `k${i}`, type: "string" })),
    rows,
  });
  const markdown = (id: string, content = "ok") => ({ id, type: "markdown", props: { content } });
  const rootWith = (children: unknown[]) => ({ root: { id: "root", type: "grid", children } });
  let deep: unknown = 1;
  for (let i = 0; i < 100; i++) deep = [deep];
  const search = (i: number) => ({
    id: `f${i}`,
    type: "search",
    bindings: [{ dataset: "d", field: "k0" }],
  });
  const values = many(1001, (i) => ({ k0: `v${i}` }));

  test.each([
    ["blocks_limit_exceeded", rootWith(many(2000, (i) => markdown(`m${i}`)))],
    [
      "dataset_rows_truncated",
      {
        datasets: {
          d: dataset(
            1,
            many(100_001, () => ({})),
          ),
        },
      },
    ],
    ["dataset_columns_truncated", { datasets: { d: dataset(501, []) } }],
    ["string_too_long", rootWith([markdown("a", "x".repeat(100_001))])],
    ["filters_limit_exceeded", { datasets: { d: dataset(1, []) }, filters: many(51, search) }],
    [
      "filter_options_limit_exceeded",
      { datasets: { d: dataset(1, values) }, filters: [{ ...search(0), type: "select" }] },
    ],
    ["value_too_deep", rootWith([{ id: "c", type: "custom", name: "any", props: { deep } }])],
  ])("reports %s", (code, extra) => {
    const run = validateJson(["-"], doc(extra));
    expect(run.first.diagnostics.map((d) => d.code)).toContain(code as Diagnostic["code"]);
  });
});

describe("long keys", () => {
  const key = "k".repeat(100_000);
  const input = doc({
    datasets: {
      [key]: {
        type: "inline",
        columns: [{ key: "a", type: "number", format: { style: "currency" } }],
        rows: [],
      },
    },
  });

  test("a path shows only the start of each long key", () => {
    const text = distill(["validate", "-"], input);
    expect(text.exitCode).toBe(1);
    expect(text.stdout).toContain(`datasets.${"k".repeat(200)}….columns[0].format`);
    expect(text.stdout.length).toBeLessThan(2_000);
    const { first } = validateJson(["-"], input);
    expect(first.diagnostics[0]?.path[1]).toBe(`${"k".repeat(200)}…`);
  });

  test("a character that takes two code units is not cut in half", () => {
    const long = `${"k".repeat(199)}😀${"k".repeat(100)}`;
    const { first } = validateJson(
      ["-"],
      doc({
        datasets: {
          [long]: {
            type: "inline",
            columns: [{ key: "a", type: "number", format: { style: "currency" } }],
            rows: [],
          },
        },
      }),
    );
    expect(first.diagnostics[0]?.path[1]).toBe(`${"k".repeat(199)}…`);
  });
});

describe("limits that add up over the document", () => {
  const rows = Array.from({ length: 1_000 }, (_, i) => ({ region: "r", sales: i }));
  const columns = [
    { key: "region", type: "string" },
    { key: "sales", type: "number" },
  ];
  const chart = {
    id: "c",
    type: "chart",
    dataset: "d",
    props: {
      chartType: "bar",
      x: "region",
      series: Array.from({ length: 501 }, () => ({ field: "sales" })),
    },
  };
  const repeats = Array.from({ length: 21 }, (_, i) => ({
    id: `r${i}`,
    type: "repeat",
    dataset: "d",
    props: {
      by: "region",
      max: 100,
      values: Array.from({ length: 100 }, (_, n) => `v${n}`),
      template: { id: "m", type: "table", props: { columns: ["sales"] } },
    },
  }));
  // Each prints 2 columns × 1,001 lines.
  const tables = Array.from({ length: 300 }, (_, i) => ({
    id: `t${i}`,
    type: "table",
    dataset: "d",
    props: {},
    print: { maxRows: 1_000 },
  }));
  // Each draws 10 columns × 1,000 lines.
  const texts = Array.from({ length: 11 }, (_, i) => ({
    id: `m${i}`,
    type: "markdown",
    props: { content: `|${"a|".repeat(10)}\n|${"-|".repeat(10)}${"\n|a".repeat(999)}` },
  }));
  const text = JSON.stringify({
    version: "1",
    meta: { title: "t" },
    datasets: { d: { type: "inline", columns, rows } },
    root: { id: "root", type: "grid", children: [chart, ...repeats, ...tables, ...texts] },
  });
  const expected: Diagnostic["code"][] = [
    "chart_series_limit_exceeded",
    "markdown_cells_limit_exceeded",
    "replicas_limit_exceeded",
    "table_cells_limit_exceeded",
    // the cells left after the limit: a warning in both modes
    "table_cells_over_recommended",
  ];

  test("are errors, and exit code 1, unless --tolerant", () => {
    const parsed = safeParseDocument(JSON.parse(text), { strict: true });
    const strict = validateJson(["-"], text);
    expect(strict.exitCode).toBe(1);
    expect(strict.first.diagnostics).toEqual(parsed.diagnostics);
    expect([...new Set(strict.first.diagnostics.map((d) => d.code))].sort()).toEqual(expected);
    const warnings = strict.first.diagnostics.filter((d) => d.severity !== "error");
    expect(warnings.map((d) => d.code)).toEqual(["table_cells_over_recommended"]);
    const tolerant = validateJson(["--tolerant", "-"], text);
    expect(tolerant.exitCode).toBe(0);
    expect(new Set(tolerant.first.diagnostics.map((d) => d.severity))).toEqual(
      new Set(["warning"]),
    );
  });
});
