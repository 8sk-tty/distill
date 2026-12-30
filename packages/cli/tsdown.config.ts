import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/bin.ts"],
  format: ["esm"],
  platform: "node",
  // `bin` in package.json points at dist/bin.js; the node platform would otherwise emit bin.mjs.
  fixedExtension: false,
  clean: true,
  // One tarball is enough to install the command: the schema package goes into dist/bin.js, and the
  // build fails if an npm package would be bundled or another one than zod imported.
  deps: { onlyBundle: [], onlyImport: ["zod"] },
});
