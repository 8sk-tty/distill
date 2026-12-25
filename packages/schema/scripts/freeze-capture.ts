// Writes the frozen v1.0.0 baselines from the code as it is now: run it again just before the release (m10.md
// 3.1). It replaces an existing baseline only with --overwrite. With --check it writes nothing and exits 1
// naming the baselines that differ from today's code; release:check runs that for 1.0.0.
//   pnpm --filter @8sk-tty/distill-schema freeze:capture [--overwrite | --check]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { CASES } from "../test/frozen/cases.ts";
import { corpus, inputs, parsedResults, REPO, surface, validator } from "../test/frozen/surface.ts";

const schema = readFileSync(join(REPO, "schema/v1.json"), "utf8");
const validate = validator(JSON.parse(schema));
const documents = corpus();
const valid = Object.keys(documents).filter((name) => validate(documents[name]));

// A computed path, so that this package's type check does not follow into the react package.
const react = await import(join(REPO, "packages/react/test/frozen/surface.ts"));
const reactSurface = react.surface();
const unread = Object.entries(reactSurface.defaults).filter(([, value]) =>
  JSON.stringify(value).includes(react.NOT_FOUND),
);
if (unread.length > 0) {
  console.error(`Defaults not found in the code: ${unread.map(([name]) => name).join(", ")}`);
  process.exit(1);
}

const all = inputs(documents, CASES);
const parsed = Object.fromEntries(
  Object.entries(parsedResults(all)).filter(
    ([name, result]) => !isDeepStrictEqual(result, all[name]!.document),
  ),
);

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
const snapshots = "test/__snapshots__/frozen-v1.0.0";
const files: [string, string][] = [
  ["schema/v1.0.0.json", schema],
  ["packages/schema/v1.0.0.json", schema],
  [`packages/schema/${snapshots}.json`, json(surface(all))],
  [
    `packages/schema/${snapshots}.documents.json`,
    `${JSON.stringify({ valid, documents, cases: CASES, parsed })}\n`,
  ],
  [`packages/react/${snapshots}.json`, json(reactSurface)],
];

if (process.argv.includes("--check")) {
  const stale = files.filter(([path, content]) => {
    const file = join(REPO, path);
    return !existsSync(file) || readFileSync(file, "utf8") !== content;
  });
  if (stale.length > 0) {
    console.error(`Stale frozen baselines:\n  ${stale.map(([path]) => path).join("\n  ")}`);
    process.exit(1);
  }
  console.log("The frozen baselines are current.");
  process.exit(0);
}

const existing = files.filter(([path]) => existsSync(join(REPO, path)));
if (existing.length > 0 && !process.argv.includes("--overwrite")) {
  const names = existing.map(([path]) => path).join("\n  ");
  console.error(
    `Frozen baselines already exist; nothing was written:\n  ${names}\n` +
      "Replacing them accepts every change since they were taken. Pass --overwrite to do that.",
  );
  process.exit(1);
}
for (const [path, content] of files) {
  writeFileSync(join(REPO, path), content);
  console.log(`wrote ${path}`);
}
