// pnpm release:check: build, pack both packages into a temp dir, check the tarballs, then run the consumers on the tarballs.
//
//   node scripts/release-check/index.mjs [--skip-build] [--no-next] [--keep]
//
// --skip-build  use the existing dist (the default builds everything first)
// --no-next     skip `next build` of apps/example-next (it uses the workspace build, not the tarballs)
// --keep        keep the temp dir (it is always kept when something fails or is unverified; its path is printed)
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkConsumers } from "./consumers.mjs";
import { packAll } from "./pack.mjs";
import { record, results } from "./lib.mjs";

const args = new Set(process.argv.slice(2));
const workDir = mkdtempSync(join(tmpdir(), "distill-release-check-"));
console.log(`work dir: ${workDir}\n`);

let packed;
try {
  packed = packAll({ workDir, skipBuild: args.has("--skip-build") });
} catch (error) {
  record("FAIL", "build and pack", `the check itself crashed: ${error instanceof Error ? error.message : String(error)}`);
}
if (packed) await checkConsumers({ workDir, tarballs: packed.tarballs, withNext: !args.has("--no-next") });

const failed = results.filter((r) => r.status === "FAIL");
const unverified = results.filter((r) => r.status === "UNVERIFIED");
console.log("\nSummary");
for (const r of results) console.log(`  ${r.status.padEnd(10)} ${r.name}`);
console.log(`\n${results.length - failed.length - unverified.length} ok, ${failed.length} failed, ${unverified.length} unverified`);

if (failed.length === 0 && unverified.length === 0 && !args.has("--keep")) rmSync(workDir, { recursive: true, force: true });
else console.log(`work dir kept: ${workDir}`);
process.exit(failed.length > 0 || !packed ? 1 : 0);
