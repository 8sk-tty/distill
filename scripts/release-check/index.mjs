// pnpm release:check: build, pack both packages into a temp dir, check the tarballs, then run the consumers on the tarballs.
// At version 1.0.0 (and its prereleases) it also fails when a frozen baseline is stale (frozen.mjs).
//
//   node scripts/release-check/index.mjs [--skip-build] [--no-next] [--keep] [--allow-unverified]
//
// Exit codes: 0 = everything ok; 1 = at least one FAIL (or the build/pack itself failed); 2 = no FAIL but at
// least one UNVERIFIED (a check that could not run, e.g. an offline install) unless --allow-unverified is given.
//
// --skip-build  use the existing dist (the default builds everything first)
// --no-next     skip `next build` of apps/example-next (it uses the workspace build, not the tarballs)
// --allow-unverified  exit 0 when the only problem is UNVERIFIED results (they are still listed in the summary)
// --keep        keep the temp dir (it is always kept when something fails or is unverified; its path is printed)
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkConsumers } from "./consumers.mjs";
import { checkFrozen } from "./frozen.mjs";
import { packAll } from "./pack.mjs";
import { record, results } from "./lib.mjs";

const args = new Set(process.argv.slice(2));
const workDir = mkdtempSync(join(tmpdir(), "distill-release-check-"));
console.log(`work dir: ${workDir}\n`);

checkFrozen({ workDir });

let packed;
try {
  packed = packAll({ workDir, skipBuild: args.has("--skip-build") });
} catch (error) {
  record(
    "FAIL",
    "build and pack",
    `the check itself crashed: ${error instanceof Error ? error.message : String(error)}`,
  );
}
if (packed)
  await checkConsumers({ workDir, tarballs: packed.tarballs, withNext: !args.has("--no-next") });

const failed = results.filter((r) => r.status === "FAIL");
const unverified = results.filter((r) => r.status === "UNVERIFIED");
console.log("\nSummary");
for (const r of results) console.log(`  ${r.status.padEnd(10)} ${r.name}`);
console.log(
  `\n${results.length - failed.length - unverified.length} ok, ${failed.length} failed, ${unverified.length} unverified`,
);

if (failed.length === 0 && unverified.length === 0 && !args.has("--keep"))
  rmSync(workDir, { recursive: true, force: true });
else console.log(`work dir kept: ${workDir}`);

let code = 0;
if (failed.length > 0 || !packed) {
  code = 1;
  console.log("exit 1: at least one check failed (FAIL)");
} else if (unverified.length > 0 && !args.has("--allow-unverified")) {
  code = 2;
  console.log(
    "exit 2: no failures, but some checks are UNVERIFIED (pass --allow-unverified to accept that)",
  );
} else if (unverified.length > 0) {
  console.log("exit 0: UNVERIFIED results accepted by --allow-unverified");
} else {
  console.log("exit 0: all checks ok");
}
process.exit(code);
