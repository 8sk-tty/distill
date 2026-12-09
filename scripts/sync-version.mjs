// Writes packages/react/package.json "version" into the VERSION literal of packages/react/src/version.ts.
// Run after `changeset version` (root script: `pnpm version-packages`).
// Only the string literal is replaced; the comment is kept. No-op when the two are equal.
// Exit 1 with a message when the VERSION pattern is not found.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifestPath = join(root, "packages/react/package.json");
const versionPath = join(root, "packages/react/src/version.ts");

const version = JSON.parse(readFileSync(manifestPath, "utf8")).version;
if (typeof version !== "string" || version === "") {
  console.error(`sync-version: no "version" string in ${manifestPath}`);
  process.exit(1);
}

const source = readFileSync(versionPath, "utf8");
const pattern = /(export const VERSION\s*=\s*)"[^"]*"/;
if (!pattern.test(source)) {
  console.error(`sync-version: \`export const VERSION = "…"\` not found in ${versionPath}`);
  process.exit(1);
}

const next = source.replace(pattern, (_, head) => `${head}${JSON.stringify(version)}`);
if (next === source) {
  console.log(`sync-version: VERSION is already ${version}`);
} else {
  writeFileSync(versionPath, next);
  console.log(`sync-version: VERSION -> ${version}`);
}
