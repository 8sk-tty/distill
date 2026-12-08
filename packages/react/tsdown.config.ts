import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  platform: "browser",
  dts: true,
  clean: false,
  // ADR 0003 / design ch.13: only the react package is a client module.
  banner: { js: '"use client";' },
});
