// Checks what an app downloads before it can draw a document: the entry of a small Vite production build, and
// everything the entry imports statically. Run it after `pnpm build` (it reads the built packages).
//
// Why: Recharts, the slide planning and the writing half of the markdown libraries are kept out of that first part.
// One static import anywhere puts them back, and no test of behaviour notices.
//
// Reading only packages/react/dist would miss the dependencies, which the app's bundler adds.
import { readFileSync, rmSync, mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

/** gzip, React included. Measured size + 5 KB; raise it only for a change that is worth the download. */
const LIMIT_KB = 301;

/** In no file of the app at all, unlike the others, which are read later. */
const WRITING = /\/node_modules\/(mdast-util-to-markdown|remark-stringify|remark-gfm)\//;

/** What must not be in the first part, by the path of the module. */
const LATER = [
  ["Recharts", /\/node_modules\/recharts\//],
  ["the slide planning", /\/packages\/react\/dist\/deck\.js$/],
  ["the drawing of the built-in charts", /\/packages\/react\/dist\/recharts-chart\.js$/],
  ["the writing half of markdown", WRITING],
];

const host = fileURLToPath(new URL("../e2e/hosts/plain/", import.meta.url));
const vite = await import(
  pathToFileURL(createRequire(join(host, "package.json")).resolve("vite")).href
);
/** The smallest app: nothing of the host's own, so that the size is the library's and React's. */
const ENTRY = "virtual:distill-app.js";
const app = {
  name: "distill-app",
  resolveId: (id) => (id === ENTRY ? id : undefined),
  load: (id) =>
    id === ENTRY
      ? `import { createElement } from "react";
         import { createRoot } from "react-dom/client";
         import { DistillRenderer } from "@8sk-tty/distill";
         createRoot(document.body).render(createElement(DistillRenderer, { document: window.report }));`
      : undefined,
};
const outDir = mkdtempSync(join(tmpdir(), "distill-initial-load-"));
const failures = [];
try {
  const { output } = await vite.build({
    root: host,
    configFile: false,
    publicDir: false,
    logLevel: "error",
    plugins: [app],
    build: { outDir, emptyOutDir: true, rollupOptions: { input: ENTRY } },
  });
  const chunks = new Map(output.filter((o) => o.type === "chunk").map((c) => [c.fileName, c]));
  const initial = new Set();
  const visit = (name) => {
    if (initial.has(name)) return;
    initial.add(name);
    for (const next of chunks.get(name).imports) visit(next);
  };
  for (const chunk of chunks.values()) if (chunk.isEntry) visit(chunk.fileName);

  const size = (names) =>
    [...names].reduce((sum, name) => sum + gzipSync(readFileSync(join(outDir, name))).length, 0) /
    1024;
  const later = [...chunks.keys()].filter((name) => !initial.has(name));
  const first = size(initial);
  console.log(
    `first load ${first.toFixed(1)} KB gzip (limit ${LIMIT_KB}), read later ${size(later).toFixed(1)} KB`,
  );
  if (first > LIMIT_KB)
    failures.push(`the first load is ${first.toFixed(1)} KB, over the limit of ${LIMIT_KB} KB`);

  const modulesOf = (names) =>
    [...names].flatMap((name) => chunks.get(name).moduleIds.map((id) => id.replaceAll("\\", "/")));
  const [now, afterwards] = [modulesOf(initial), modulesOf(later)];
  for (const [what, path] of LATER) {
    const found = now.find((id) => path.test(id));
    if (found) failures.push(`${what} is in the first load: ${found}`);
    // A renamed file would make the line above pass for nothing.
    else if (path !== WRITING && !afterwards.some((id) => path.test(id)))
      failures.push(`${what} is in no file at all: has its path changed?`);
  }
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
if (failures.length > 0) {
  for (const failure of failures) console.error(`check-initial-load failed: ${failure}`);
  process.exit(1);
}
console.log("check-initial-load ok");
