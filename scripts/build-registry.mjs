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

/** The text of a built file. oxfmt ignores registry/public/r, so the plain layout is enough. */
function serialize(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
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
      return [`${item.name}.json`, serialize({ $schema: ITEM_SCHEMA, ...item, files })];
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
