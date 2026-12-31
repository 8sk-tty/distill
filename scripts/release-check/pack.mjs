// Builds, packs the packages into a temp dir and checks what the tarballs contain.
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSize, kb, listTarball, readFromTarball, record, REPO, run } from "./lib.mjs";

const PACKAGES = [
  {
    name: "@8sk-tty/distill-schema",
    dir: "packages/schema",
    required: [
      "dist/index.js",
      "dist/index.d.ts",
      "v1.json",
      "v1.0.0.json",
      "README.md",
      "LICENSE",
      "package.json",
    ],
    sized: ["dist/index.js"],
  },
  {
    name: "@8sk-tty/distill",
    dir: "packages/react",
    required: [
      "dist/index.js",
      "dist/index.d.ts",
      "dist/styles.css",
      "README.md",
      "LICENSE",
      "package.json",
    ],
    // index.js is the entry; which code is in which other file is the bundler's choice.
    sized: ["dist/index.js", "dist/*.js", "dist/styles.css"],
    // `VERSION` (src/version.ts) is a literal that `changeset version` does not touch; it must match the packed manifest.
    versionConstant: true,
  },
  {
    name: "@8sk-tty/distill-cli",
    dir: "packages/cli",
    required: ["dist/bin.js", "README.md", "LICENSE", "package.json"],
    sized: ["dist/bin.js"],
  },
];

const DIST_JS = /^dist\/[^/]+\.js$/;

/** Every string target of an `exports` map, with the path of conditions that led to it. */
function exportTargets(node, path = []) {
  if (node === null) return []; // `null` blocks a path; there is no file behind it
  if (typeof node === "string") return [{ path, target: node }];
  if (Array.isArray(node)) return node.flatMap((value) => exportTargets(value, path)); // fallback list: every entry is a target, the index is not a condition
  return Object.entries(node).flatMap(([key, value]) => exportTargets(value, [...path, key]));
}

/** Builds and packs; returns { tarballs: { [packageName]: path }, sizes } or throws on a failed build or pack. */
export function packAll({ workDir, skipBuild }) {
  const logFile = join(workDir, "logs", "pack.log");
  if (!skipBuild) {
    const build = run("pnpm", ["build"], { logFile });
    if (build.status !== 0) {
      record("FAIL", "pnpm build", `exit ${build.status} (log: ${logFile})`);
      return undefined;
    }
    record("ok", "pnpm build", "exit 0");
  }

  const tarballs = {};
  const sizes = [];
  let schemaFiles = [];
  const dest = join(workDir, "tarballs");
  for (const pkg of PACKAGES) {
    const before = new Set(readdirSyncSafe(dest));
    const packed = run("pnpm", ["pack", "--pack-destination", dest], {
      cwd: join(REPO, pkg.dir),
      logFile,
    });
    const created = readdirSyncSafe(dest).find(
      (file) => !before.has(file) && file.endsWith(".tgz"),
    );
    if (packed.status !== 0 || !created) {
      record("FAIL", `pnpm pack ${pkg.name}`, `exit ${packed.status} (log: ${logFile})`);
      return undefined;
    }
    const tgz = join(dest, created);
    tarballs[pkg.name] = tgz;

    const files = listTarball(tgz);
    if (pkg.name === "@8sk-tty/distill-schema") schemaFiles = files;
    console.log(
      `\n${pkg.name}  ${created}  (${kb(statSync(tgz).size)} packed, ${files.length} files)`,
    );
    for (const file of files) console.log(`  ${file}`);

    const missing = pkg.required.filter((entry) => !files.includes(entry));
    record(
      missing.length === 0 ? "ok" : "FAIL",
      `${pkg.name}: required files`,
      missing.length === 0 ? pkg.required.join(", ") : `missing: ${missing.join(", ")}`,
    );

    if (!files.includes("package.json")) {
      record("FAIL", `${pkg.name}: packed manifest`, "package.json is not in the tarball");
      continue;
    }
    const manifest = JSON.parse(readFromTarball(tgz, "package.json").toString("utf8"));
    const workspaceRanges = [
      "dependencies",
      "devDependencies",
      "peerDependencies",
      "optionalDependencies",
    ].flatMap((field) =>
      Object.entries(manifest[field] ?? {})
        .filter(([, range]) => String(range).includes("workspace:"))
        .map(([dep, range]) => `${field}.${dep}=${range}`),
    );
    record(
      workspaceRanges.length === 0 ? "ok" : "FAIL",
      `${pkg.name}: packed manifest has no workspace: ranges`,
      workspaceRanges.join(", "),
    );

    if (pkg.versionConstant) {
      const label = `${pkg.name}: VERSION in the packed JavaScript equals the packed manifest version`;
      const match = files
        .filter((file) => DIST_JS.test(file))
        .map((file) =>
          /\bVERSION\s*=\s*"([^"]+)"/.exec(readFromTarball(tgz, file).toString("utf8")),
        )
        .find(Boolean);
      if (!match) record("FAIL", label, `no VERSION = "..." found in dist/*.js`);
      else
        record(
          match[1] === manifest.version ? "ok" : "FAIL",
          label,
          `VERSION ${match[1]}, manifest ${manifest.version}`,
        );
    }

    // Every file an `exports` entry points at must be in the tarball. The "distill-source" condition is
    // the monorepo's own (src is not shipped), so it is skipped.
    const dangling = exportTargets(manifest.exports ?? {})
      .filter(({ path }) => !path.includes("distill-source"))
      .map(({ target }) => target.replace(/^\.\//, ""))
      .filter((target) => !files.includes(target));
    record(
      dangling.length === 0 ? "ok" : "FAIL",
      `${pkg.name}: every exports target is packed`,
      dangling.join(", "),
    );

    const sized = pkg.sized.flatMap((name) =>
      name === "dist/*.js" ? files.filter((file) => DIST_JS.test(file)) : [name],
    );
    for (const entry of new Set(sized.filter((name) => files.includes(name)))) {
      const bytes = readFromTarball(tgz, entry);
      sizes.push({ pkg: pkg.name, entry, raw: bytes.length, gzip: gzipSize(bytes) });
    }
  }

  // The schema package ships the same JSON Schemas as the repository (a test checks the working-tree copies too).
  for (const name of ["v1.json", "v1.0.0.json"]) {
    const jsonLabel = `@8sk-tty/distill-schema: packed ${name} equals schema/${name}`;
    if (!schemaFiles.includes(name)) {
      record("FAIL", jsonLabel, `${name} is not in the tarball`);
    } else {
      const shipped = readFromTarball(tarballs["@8sk-tty/distill-schema"], name);
      const repoCopy = readFileSync(join(REPO, "schema", name));
      record(repoCopy.equals(shipped) ? "ok" : "FAIL", jsonLabel);
    }
  }

  console.log("\nSizes (from the tarballs)");
  console.log("package                    file                          raw       gzip");
  for (const s of sizes)
    console.log(
      `${s.pkg.padEnd(26)} ${s.entry.padEnd(24)} ${kb(s.raw).padStart(10)} ${kb(s.gzip).padStart(10)}`,
    );
  for (const [name, tgz] of Object.entries(tarballs))
    console.log(
      `${name.padEnd(26)} (tarball)${"".padEnd(15)} ${kb(statSync(tgz).size).padStart(10)}`,
    );
  console.log(
    "(dist/index.js is the main entry; scripts/check-initial-load.mjs measures what an app downloads first)\n",
  );

  checkInstalledCli({ tarballs, workDir, logFile });

  return { tarballs, sizes };
}

/**
 * The CLI's tarball alone must be enough, as its README says: the schema package is bundled, peers
 * are not auto-installed, and zod is not listed.
 */
function checkInstalledCli({ tarballs, workDir, logFile }) {
  const label = "@8sk-tty/distill-cli: installed from its tarball alone, `distill validate` runs";
  const dir = join(workDir, "consumers", "cli");
  mkdirSync(dir, { recursive: true });
  const dependencies = { "@8sk-tty/distill-cli": `file:${tarballs["@8sk-tty/distill-cli"]}` };
  writeFileSync(join(dir, "package.json"), JSON.stringify({ private: true, dependencies }));
  // Its own workspace root, so that the settings of an outer one do not apply.
  writeFileSync(join(dir, "pnpm-workspace.yaml"), "packages: []\n");
  const args = [
    "install",
    "--offline",
    "--no-frozen-lockfile",
    "--config.auto-install-peers=false",
  ];
  if (run("pnpm", args, { cwd: dir, logFile }).status !== 0)
    return record("UNVERIFIED", label, `offline install failed (log: ${logFile})`);
  if (!/autoInstallPeers: false/.test(readFileSync(join(dir, "pnpm-lock.yaml"), "utf8")))
    return record("FAIL", label, "pnpm did not apply auto-install-peers=false");

  const sample = join(REPO, "samples/clean/kpi-dashboard.json");
  const { status } = run(join(dir, "node_modules/.bin/distill"), ["validate", sample], {
    cwd: dir,
    logFile,
  });
  record(
    status === 0 ? "ok" : "FAIL",
    label,
    `exit ${status} on samples/clean/kpi-dashboard.json (autoInstallPeers: false, zod not listed)`,
  );
}

function readdirSyncSafe(dir) {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}
