// Checks the BUILT package (every JavaScript file of dist), not the source. Runs right after tsdown in `pnpm build`.
//
// Why: the library build (tsdown, platform "browser") replaces the literal `process.env.NODE_ENV` with
// "development" and drops the dead branch, so the production guard of the `imageOrigins` warning
// vanished from the published file and every consumer's production build kept logging it. Tests that
// run on the source (`bun test --conditions=distill-source`) cannot see that, so this reads the output.
//
// What it checks, on the `warnInvalidImageOrigins` function as it stands in dist (cut out by
// extract-function.mjs, which does not depend on the layout of the build output):
//   1. the literal `process.env.NODE_ENV` is still there (an app bundler can still replace it);
//   2. replaced by "production" (what an app bundler does) it is silent;
//   3. replaced by "development" it warns;
//   4. nothing replaced and no `process` (a browser) it does not throw and it warns.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { extractFunction } from "./extract-function.mjs";

const dist = fileURLToPath(new URL("../dist/", import.meta.url));
// Which file a function ends up in is the bundler's choice.
const source = readdirSync(dist)
  .filter((file) => file.endsWith(".js"))
  .map((file) => readFileSync(dist + file, "utf8"))
  .join("\n");

let fn;
try {
  fn = extractFunction(source, "warnInvalidImageOrigins");
} catch (error) {
  fail(`dist: ${error.message}`);
}

const LITERAL = "process.env.NODE_ENV";
if (!fn.includes(LITERAL))
  fail(
    `warnInvalidImageOrigins has no literal ${LITERAL}: the library build replaced it, so no app bundler can silence the warning in production`,
  );

/** Runs the function as the page would (`process` hidden unless given) and counts console.warn calls. */
function run(body, processValue) {
  let warnings = 0;
  const factory = new Function(
    "process",
    "console",
    `const warned = new Set();\n${body}\nreturn warnInvalidImageOrigins;`,
  );
  const call = factory(processValue, { warn: () => (warnings += 1) });
  call(["https://dist-check.example.com/path"]);
  return warnings;
}

const cases = [
  ['replaced by "production"', fn.replaceAll(LITERAL, '"production"'), undefined, 0],
  ['replaced by "development"', fn.replaceAll(LITERAL, '"development"'), undefined, 1],
  ["not replaced, no `process` (a browser)", fn, undefined, 1],
  ["not replaced, process.env.NODE_ENV = production", fn, { env: { NODE_ENV: "production" } }, 0],
];
for (const [label, body, processValue, expected] of cases) {
  let warnings;
  try {
    warnings = run(body, processValue);
  } catch (error) {
    fail(`${label}: warnInvalidImageOrigins threw (${error})`);
  }
  if (warnings !== expected) fail(`${label}: expected ${expected} warning(s), got ${warnings}`);
}
console.log(`check-dist ok: ${LITERAL} is kept in dist and behaves in ${cases.length} cases`);

function fail(message) {
  console.error(`check-dist failed: ${message}`);
  process.exit(1);
}
