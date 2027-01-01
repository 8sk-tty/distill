// node validate.mjs <file>
// Exit code 0 when the document passes strict validation (warnings are printed), 1 otherwise.
import { readFileSync } from "node:fs";
import { check } from "./check.mjs";

const [file] = process.argv.slice(2);
if (file === undefined) {
  console.error("usage: node validate.mjs <file>");
  process.exit(1);
}
let document;
try {
  document = JSON.parse(readFileSync(file, "utf8"));
} catch (error) {
  console.error(`${file}: ${error.message}`);
  process.exit(1);
}
if (check(document)) console.log(`OK ${file}`);
else process.exitCode = 1;
