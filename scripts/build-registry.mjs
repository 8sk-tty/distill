// Builds the shadcn registry items (registry/public/r/<name>.json) from registry/registry.json:
// each item with the content of its files, as `shadcn build` writes it. Node built-ins only.
//
//   node scripts/build-registry.mjs
//
// The output is committed; registry/test and CI fail when it is stale.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REGISTRY_DIR = fileURLToPath(new URL("../registry/", import.meta.url));
const ITEM_SCHEMA = "https://ui.shadcn.com/schema/registry-item.json";
/** oxfmt's default line width: the committed files have to pass `pnpm format:check`. */
const WIDTH = 100;

/**
 * JSON laid out as oxfmt leaves it: objects one key per line, and an array of strings on one line
 * when it fits. `comma` is 1 when a comma follows the value on its last line.
 */
function serialize(value, indent = "", lead = 0, comma = 0) {
  if (typeof value !== "object" || value === null) return JSON.stringify(value);
  const inner = `${indent}  `;
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    if (value.every((v) => typeof v === "string")) {
      const line = `[${value.map((v) => JSON.stringify(v)).join(", ")}]`;
      if (indent.length + lead + line.length + comma <= WIDTH) return line;
    }
    const items = value.map(
      (v, i) => `${inner}${serialize(v, inner, 0, Number(i < value.length - 1))}`,
    );
    return `[\n${items.join(",\n")}\n${indent}]`;
  }
  const entries = Object.entries(value).map(([key, v], i, all) => {
    const head = `${JSON.stringify(key)}: `;
    return `${inner}${head}${serialize(v, inner, head.length, Number(i < all.length - 1))}`;
  });
  return entries.length === 0 ? "{}" : `{\n${entries.join(",\n")}\n${indent}}`;
}

/** The built files by name. Reads `<dir>/registry.json` and the files it lists; writes nothing. */
export function buildRegistry(dir = REGISTRY_DIR) {
  const { items } = JSON.parse(readFileSync(join(dir, "registry.json"), "utf8"));
  return Object.fromEntries(
    items.map((item) => {
      const files = item.files.map((file) => ({
        ...file,
        content: readFileSync(join(dir, file.path), "utf8"),
      }));
      return [`${item.name}.json`, `${serialize({ $schema: ITEM_SCHEMA, ...item, files })}\n`];
    }),
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const built = buildRegistry();
  const out = join(REGISTRY_DIR, "public/r");
  // Recreated, so that the output of a removed item does not stay behind.
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const [name, content] of Object.entries(built)) writeFileSync(join(out, name), content);
  console.log(`registry/public/r: ${Object.keys(built).join(", ")}`);
}
