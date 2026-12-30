import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Port per worktree: PLAYGROUND_PORT (default 5173). e2e starts its own server on that port.
const port = Number(process.env.PLAYGROUND_PORT ?? 5173);

const page = (name: string) => resolve(import.meta.dirname, `${name}.html`);

export default defineConfig(({ command, mode }) => {
  // The script `e2e`: every page of this directory, bundled once for the browser tests. A dev server would send each
  // page as some 400 modules, and a test opens a page about 3,000 times. The mode keeps React's development build, whose
  // warnings the specs listen for (e2e/tests/react-development.spec.ts); the code is neither minified nor lowered, so
  // that it stays what the dev server would send.
  // The script names its output folder after the port: Vite refuses a second preview of one project, but only after the
  // second build, which would already have emptied the folder that the running tests are served from.
  const forTests = command === "build" && mode === "development";
  return {
    plugins: [react()],
    // Use the packages' TypeScript sources (export condition "distill-source"): no build needed
    // for JS. The stylesheet still comes from the built dist/styles.css (predev, prebuild and pree2e build it).
    resolve: { conditions: ["distill-source"] },
    server: { port, strictPort: true, fs: { allow: ["../.."] } },
    preview: { port, strictPort: true },
    build: {
      ...(forTests && { minify: false, target: "esnext" }),
      rollupOptions: {
        input: forTests
          ? readdirSync(import.meta.dirname)
              .filter((file) => file.endsWith(".html"))
              .map((file) => resolve(import.meta.dirname, file))
          : ["index", "e2e", "e2e-print", "e2e-scroll", "parts"].map(page),
      },
    },
  };
});
