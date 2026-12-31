// Consumer checks against the PACKED tarballs, in temp dirs outside the repository.
// Installs run with --offline from the local pnpm store; if a package is missing from the store the check is
// recorded as UNVERIFIED (with the reason), never skipped silently.
import { createRequire } from "node:module";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { gzipSize, kb, parseJsonc, readJson, record, REPO, run } from "./lib.mjs";

const SCHEMA = "@8sk-tty/distill-schema";
const REACT = "@8sk-tty/distill";
const TSC = join(REPO, "node_modules/typescript/bin/tsc");

/** Writes package.json (tarballs as file: deps, both overridden so distill's own dependency on the schema resolves to the tarball) and installs offline. */
function install(dir, { tarballs, dependencies, devDependencies = {}, logFile }) {
  mkdirSync(dir, { recursive: true });
  const withTarballs = (deps) =>
    Object.fromEntries(
      Object.entries(deps).map(([name, range]) => [
        name,
        range === "TARBALL" ? `file:${tarballs[name]}` : range,
      ]),
    );
  const manifest = {
    name: "release-check-consumer",
    private: true,
    type: "module",
    dependencies: withTarballs(dependencies),
    devDependencies: withTarballs(devDependencies),
  };
  writeFileSync(join(dir, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  // pnpm 12 reads overrides from pnpm-workspace.yaml (the "pnpm" field in package.json is ignored).
  writeFileSync(
    join(dir, "pnpm-workspace.yaml"),
    `overrides:\n  "${SCHEMA}": "file:${tarballs[SCHEMA]}"\n`,
  );
  return run("pnpm", ["install", "--offline", "--no-frozen-lockfile"], { cwd: dir, logFile });
}

/** Dependencies of a repo consumer, with workspace:* replaced by the TARBALL marker. */
function depsOf(consumerDir) {
  const pkg = readJson(join(REPO, consumerDir, "package.json"));
  const mark = (deps = {}) =>
    Object.fromEntries(
      Object.entries(deps).map(([name, range]) => [
        name,
        String(range).startsWith("workspace:") ? "TARBALL" : range,
      ]),
    );
  return { dependencies: mark(pkg.dependencies), devDependencies: mark(pkg.devDependencies) };
}

function typecheckConsumer({ name, repoDir, workDir, tarballs, logFile }) {
  const label = `consumer ${name} (packed tarballs): typecheck`;
  const dir = join(workDir, "consumers", name);
  const installed = install(dir, { tarballs, logFile, ...depsOf(repoDir) });
  if (installed.status !== 0)
    return record("UNVERIFIED", label, `offline install failed (log: ${logFile})`);

  cpSync(join(REPO, repoDir, "src"), join(dir, "src"), { recursive: true });
  // The repo's tsconfig extends ../../../tsconfig.base.json; flatten it so it works outside the repo.
  const base = JSON.parse(readFileSync(join(REPO, "tsconfig.base.json"), "utf8")).compilerOptions;
  // The consumer tsconfig is JSONC (comments).
  const own = parseJsonc(readFileSync(join(REPO, repoDir, "tsconfig.json"), "utf8"));
  writeFileSync(
    join(dir, "tsconfig.json"),
    `${JSON.stringify({ compilerOptions: { ...base, ...own.compilerOptions }, include: own.include }, null, 2)}\n`,
  );

  const tsc = run("node", [TSC, "-p", "tsconfig.json"], { cwd: dir, logFile });
  // The tsc result is what decides; the versions are only for the report, so a missing manifest must not hide it.
  const versionOf = (pkg) => {
    const manifest = join(dir, "node_modules", pkg, "package.json");
    if (!existsSync(manifest)) return "not installed";
    try {
      return readJson(manifest).version ?? "?";
    } catch {
      return "unreadable";
    }
  };
  record(
    tsc.status === 0 ? "ok" : "FAIL",
    label,
    `react ${versionOf("react")}, @types/react ${versionOf("@types/react")}, tsc exit ${tsc.status}`,
  );
}

function nodeConsumer({ workDir, tarballs, logFile }) {
  const label = "consumer node ESM (packed schema tarball): import";
  const dir = join(workDir, "consumers", "node");
  const installed = install(dir, { tarballs, logFile, ...depsOf("e2e/consumers/node") });
  if (installed.status !== 0)
    return record("UNVERIFIED", label, `offline install failed (log: ${logFile})`);
  cpSync(join(REPO, "e2e/consumers/node/index.mjs"), join(dir, "index.mjs"));
  const result = run("node", ["index.mjs"], { cwd: dir, logFile });
  record(result.status === 0 ? "ok" : "FAIL", label, result.output.trim().split("\n").at(-1));

  // The JSON Schema subpaths go through the package's `exports` map (the README promises these imports).
  const subpaths = ["v1.json", "schema/v1.json", "schema/v1.0.0.json"];
  const subpathLabel = `consumer node ESM (packed schema tarball): import ${subpaths.join(", ")} through exports`;
  writeFileSync(
    join(dir, "subpath.mjs"),
    [
      ...subpaths.map((path, i) => `import s${i} from "${SCHEMA}/${path}" with { type: "json" };`),
      `for (const schema of [${subpaths.map((_, i) => `s${i}`).join(", ")}])`,
      `  if (typeof schema.$id !== "string" || schema.$schema === undefined) throw new Error("JSON Schema subpath import failed");`,
      `console.log("JSON Schema subpaths ok: " + s0.$id);`,
      "",
    ].join("\n"),
  );
  const subpath = run("node", ["subpath.mjs"], { cwd: dir, logFile });
  record(
    subpath.status === 0 ? "ok" : "FAIL",
    subpathLabel,
    subpath.output.trim().split("\n").at(-1),
  );
}

/** `"$schema": "./node_modules/@8sk-tty/distill-schema/v1.json"` resolves to the shipped file, and the repo's ajv validates a document against it. */
async function jsonSchemaConsumer({ workDir, tarballs, logFile }) {
  const label = "consumer $schema (packed v1.json): validate with the repo's ajv";
  const dir = join(workDir, "consumers", "json-schema");
  const installed = install(dir, { tarballs, logFile, ...depsOf("e2e/consumers/node") });
  if (installed.status !== 0)
    return record("UNVERIFIED", label, `offline install failed (log: ${logFile})`);

  const doc = {
    $schema: "./node_modules/@8sk-tty/distill-schema/v1.json",
    version: "1",
    meta: { title: "release check" },
    root: {
      id: "root",
      type: "grid",
      children: [{ id: "note", type: "markdown", props: { content: "ok" } }],
    },
  };
  const docPath = join(dir, "report.json");
  writeFileSync(docPath, `${JSON.stringify(doc, null, 2)}\n`);

  // ajv is a devDependency of the schema package: resolve it the way that package would.
  const ajvModule = createRequire(join(REPO, "packages/schema/package.json"))("ajv/dist/2020.js");
  const Ajv2020 = ajvModule.default ?? ajvModule;
  const schemaPath = join(dir, doc.$schema); // what an editor does with a relative $schema
  if (!existsSync(schemaPath))
    return record("FAIL", label, `${doc.$schema} does not resolve in the installed package`);
  const validate = new Ajv2020({ allErrors: true, validateFormats: false }).compile(
    JSON.parse(readFileSync(schemaPath, "utf8")),
  );
  const valid = validate(JSON.parse(readFileSync(docPath, "utf8")));
  // A document that must fail, so a schema that accepts everything cannot pass this check.
  const invalid = validate({ ...doc, version: "2" });
  const ok = valid === true && invalid === false;
  record(
    ok ? "ok" : "FAIL",
    label,
    `valid document: ${valid}, version "2" document rejected: ${invalid === false}${valid ? "" : ` errors: ${JSON.stringify(validate.errors?.slice(0, 3))}`}`,
  );
}

function viteConsumer({ workDir, tarballs, logFile }) {
  const label = "consumer Vite build (packed tarballs): @8sk-tty/distill + styles.css";
  const dir = join(workDir, "consumers", "vite");
  const reactDeps = depsOf("e2e/consumers/react19");
  const vite = readJson(join(REPO, "e2e/hosts/plain/package.json")).devDependencies.vite;
  const installed = install(dir, {
    tarballs,
    logFile,
    dependencies: reactDeps.dependencies,
    devDependencies: { ...reactDeps.devDependencies, vite },
  });
  if (installed.status !== 0)
    return record("UNVERIFIED", label, `offline install failed (log: ${logFile})`);

  writeFileSync(
    join(dir, "index.html"),
    `<!doctype html>\n<html lang="ja"><head><meta charset="UTF-8" /><title>release check</title></head><body><div id="root"></div><script type="module" src="/main.js"></script></body></html>\n`,
  );
  writeFileSync(
    join(dir, "main.js"),
    [
      `import { createElement } from "react";`,
      `import { createRoot } from "react-dom/client";`,
      `import { DistillRenderer } from "${REACT}";`,
      `import "${REACT}/styles.css";`,
      `const document = { version: "1", meta: { title: "release check" }, root: { id: "root", type: "grid", children: [{ id: "note", type: "markdown", props: { content: "ok" } }] } };`,
      `createRoot(globalThis.document.getElementById("root")).render(createElement(DistillRenderer, { document }));`,
      "",
    ].join("\n"),
  );

  const build = run("node", [join(dir, "node_modules/vite/bin/vite.js"), "build"], {
    cwd: dir,
    logFile,
  });
  const assets = existsSync(join(dir, "dist/assets")) ? readdirSync(join(dir, "dist/assets")) : [];
  const css = assets.find((file) => file.endsWith(".css"));
  const js = assets.filter((file) => file.endsWith(".js"));
  if (build.status !== 0 || !css || js.length === 0)
    return record(
      "FAIL",
      label,
      `exit ${build.status}, assets: ${assets.join(", ") || "(none)"} (log: ${logFile})`,
    );

  const cssText = readFileSync(join(dir, "dist/assets", css));
  const hasLayer = cssText.toString("utf8").includes("@layer distill");
  // Vite names every script the entry imports statically in index.html (the entry itself and `modulepreload` links).
  const html = readFileSync(join(dir, "dist/index.html"), "utf8");
  const first = js.filter((file) => html.includes(`/${file}"`));
  const gzipOf = (files) =>
    kb(
      files.reduce((sum, file) => sum + gzipSize(readFileSync(join(dir, "dist/assets", file))), 0),
    );
  record(
    hasLayer ? "ok" : "FAIL",
    label,
    `vite build exit 0; JS gzip ${gzipOf(first)} at first, ${gzipOf(js.filter((file) => !first.includes(file)))} later, CSS ${kb(cssText.length)} (${kb(gzipSize(cssText))} gzip), CSS has "@layer distill": ${hasLayer}`,
  );
}

/** `next build` of apps/example-next. It links the WORKSPACE build (workspace:*), not the tarballs. */
function nextBuild({ workDir }) {
  const label =
    "apps/example-next: next build (against the WORKSPACE build, not the packed tarballs)";
  const logFile = join(workDir, "logs", "next-build.log");
  const result = run("pnpm", ["--filter", "distill-example-next", "build"], { logFile });
  record(result.status === 0 ? "ok" : "FAIL", label, `exit ${result.status} (log: ${logFile})`);
}

/** A check that throws (a missing file, a parse error) is recorded as FAIL, so the summary and the exit code always happen. */
async function guarded(label, check) {
  try {
    await check();
  } catch (error) {
    record(
      "FAIL",
      label,
      `the check itself crashed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function checkConsumers({ workDir, tarballs, withNext }) {
  const logFile = join(workDir, "logs", "consumers.log");
  const args = { workDir, tarballs, logFile };
  await guarded("consumer react18 (packed tarballs): typecheck", () =>
    typecheckConsumer({ name: "react18", repoDir: "e2e/consumers/react18", ...args }),
  );
  await guarded("consumer react19 (packed tarballs): typecheck", () =>
    typecheckConsumer({ name: "react19", repoDir: "e2e/consumers/react19", ...args }),
  );
  await guarded("consumer node ESM (packed schema tarball)", () => nodeConsumer(args));
  await guarded("consumer $schema (packed v1.json)", () => jsonSchemaConsumer(args));
  await guarded("consumer Vite build (packed tarballs)", () => viteConsumer(args));
  if (withNext) await guarded("apps/example-next: next build", () => nextBuild({ workDir }));
  else record("UNVERIFIED", "apps/example-next: next build", "skipped (--no-next)");
}
