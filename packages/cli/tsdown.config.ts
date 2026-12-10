import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/bin.ts"],
  format: ["esm"],
  platform: "node",
  // `bin` in package.json points at dist/bin.js; the node platform would otherwise emit bin.mjs.
  fixedExtension: false,
  clean: true,
});
