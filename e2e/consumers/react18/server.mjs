// Draws every sample on the server with React 18.3, in the three modes: React must report nothing.
// (React 18 warns about `useLayoutEffect` there, React 19 does not.) The server draws the blocks of a
// dashboard and a report, without the parts that load later; of slides it draws only the frame.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";

// The library's own node_modules hold React 19, so its imports of React are redirected to this folder's.
const from18 = createRequire(import.meta.url);
registerHooks({
  resolve: (name, context, next) =>
    /^react(-dom|-is)?(\/|$)/.test(name)
      ? next(name, { ...context, parentURL: import.meta.url })
      : next(name, context),
});
assert.match(from18("react").version, /^18\./);

const { createElement } = await import("react");
const { renderToString } = await import("react-dom/server");
const { DistillRenderer } = await import("@8sk-tty/distill");

const reported = new Set();
console.error = (...args) => reported.add(args.map(String).join(" ").slice(0, 300));
const samples = new URL("../../../samples/clean/", import.meta.url);
let drawn = 0;
for (const file of readdirSync(samples).filter((name) => name.endsWith(".json"))) {
  const document = JSON.parse(readFileSync(new URL(file, samples), "utf8"));
  for (const mode of ["dashboard", "report", "slides"]) {
    const html = renderToString(createElement(DistillRenderer, { document, mode }));
    // The root is a block too: one more has to be drawn.
    const part = mode === "slides" ? /data-distill-slides/ : /data-distill-block="(?!root")/;
    assert.match(html, part, `${file} (${mode}) drew nothing`);
    drawn++;
  }
}
assert.ok(drawn > 0);
assert.deepEqual([...reported], []);
console.log(`react18 server render: ${drawn} draws, nothing reported`);
