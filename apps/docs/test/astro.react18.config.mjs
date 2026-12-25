// The site built with React 18.3, taken from e2e/consumers/react18, so that the lockfile stays as it is.
// Used by test/check-preview.mjs --react18. Output goes to dist/react18.
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { defineConfig, mergeConfig } from "astro/config";
import base from "../astro.config.mjs";

const from18 = createRequire(
  new URL("../../../e2e/consumers/react18/package.json", import.meta.url),
);

// The packages' own node_modules hold React 19, so every import is redirected, subpaths included.
const alias = ["react", "react-dom", "react-is"].map((name) => ({
  find: new RegExp(`^${name}(?=/|$)`),
  replacement: dirname(from18.resolve(`${name}/package.json`)),
}));

export default mergeConfig(
  base,
  defineConfig({
    outDir: "./dist/react18",
    cacheDir: "./node_modules/.astro-react18",
    vite: {
      cacheDir: "./node_modules/.vite-react18",
      resolve: { alias },
      // Without this the server side loads React from node_modules and only the browser gets 18.3.
      ssr: { noExternal: true },
    },
  }),
);
