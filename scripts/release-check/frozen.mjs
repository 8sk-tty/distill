// The v1.0.0 freeze at release time (m10.md 3.1): the baselines must be those of the code being released.
import { join } from "node:path";
import { record, readJson, REPO, run } from "./lib.mjs";

/** Only for 1.0.0 and its prereleases: after 1.0.0 the surface may legitimately be larger than the baselines. */
export const needsFrozenCheck = (version) => /^1\.0\.0(-[0-9A-Za-z.-]+)?$/.test(version);

export function checkFrozen({ workDir }) {
  const { version } = readJson(join(REPO, "packages/react/package.json"));
  if (!needsFrozenCheck(version)) return;
  const args = ["--filter", "@8sk-tty/distill-schema", "freeze:capture", "--check"];
  const { status } = run("pnpm", args, { logFile: join(workDir, "logs/frozen.log") });
  record(
    status === 0 ? "ok" : "FAIL",
    "frozen v1.0.0 baselines are current",
    status === 0 ? "" : "see the stale files above (logs/frozen.log)",
  );
}
