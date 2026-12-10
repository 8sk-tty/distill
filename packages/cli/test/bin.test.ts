import { expect, test } from "bun:test";
import { join } from "node:path";

test("the stub prints its usage and exits 2", () => {
  const run = Bun.spawnSync([process.execPath, join(import.meta.dirname, "../src/bin.ts")]);
  expect(run.stderr.toString()).toContain("Usage: distill");
  expect(run.exitCode).toBe(2);
});
