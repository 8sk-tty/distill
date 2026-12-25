import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const NODE_DIR = join(import.meta.dirname, "..");
export const PYTHON_DIR = join(NODE_DIR, "../batch-python");

export const temp = () => mkdtempSync(join(tmpdir(), "distill-batch-"));
export const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
export const data = (name) => readFileSync(join(NODE_DIR, "data", name), "utf8");

export function file(dir, name, content) {
  const path = join(dir, name);
  writeFileSync(path, content);
  return path;
}

export function python(args) {
  // Not skipped: without python3 the Python sample is unchecked.
  if (!Bun.which("python3")) {
    throw new Error("python3 was not found on PATH; it is needed to test examples/batch-python");
  }
  return run("python3", [join(PYTHON_DIR, "build.py"), ...args]);
}

/** Real processes, as a batch job starts them. */
export function run(command, args) {
  const result = Bun.spawnSync([command, ...args], {
    // `pnpm test` runs before `pnpm build`, so the samples read the schema package's source here.
    // CI runs them again against the built package.
    env: { ...process.env, NODE_OPTIONS: "--conditions=distill-source" },
  });
  return {
    exitCode: result.exitCode,
    output: `${result.stdout.toString()}${result.stderr.toString()}`,
  };
}
