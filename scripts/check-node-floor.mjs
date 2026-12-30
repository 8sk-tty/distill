// Runs what a consumer runs in Node (schema, CLI, server rendering) on the oldest Node that `engines` allows.
// Build first, then call it with that Node: `<node 22.0.0> scripts/check-node-floor.mjs`.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const manifest = (name) => JSON.parse(readFileSync(`${root}packages/${name}/package.json`, "utf8"));
const floors = new Set(["schema", "react", "cli"].map((name) => manifest(name).engines?.node));
assert.equal(floors.size, 1, `engines.node differs between the packages: ${[...floors]}`);
const [floor] = floors;
const current = process.versions.node;
assert.equal(`>=${current}`, floor, `run this with the oldest Node of ${floor}, not ${current}`);

const sample = `${root}samples/clean/kpi-dashboard.json`;
const run = (cwd, ...args) =>
  execFileSync(process.execPath, args, { cwd: `${root}${cwd}`, stdio: "inherit" });
run("packages/schema", "scripts/smoke-node.mjs");
run("e2e/consumers/node", "index.mjs");
run("", "packages/cli/dist/bin.js", "validate", sample);

const require = createRequire(`${root}packages/react/package.json`);
const { createElement } = require("react");
const { renderToString } = require("react-dom/server");
const { DistillRenderer } = await import(
  new URL("../packages/react/dist/index.js", import.meta.url).href
);
const document = JSON.parse(readFileSync(sample, "utf8"));
const html = renderToString(createElement(DistillRenderer, { document, mode: "dashboard" }));
assert.ok(html.includes("月間売上"), "the server HTML has no KPI label");
console.log(`node ${current}: schema, CLI and server rendering ok`);
