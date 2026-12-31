import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  platform: "browser",
  // Without this, the browser platform replaces `process.env.NODE_ENV` with "development" while the
  // library is built and drops every dev-only branch, so the published file could never be silenced
  // by a consumer's bundler. Mapping it to itself leaves the literal in dist (the consumer's bundler
  // replaces it; `scripts/check-dist.mjs`, run by `pnpm build`, checks that it stays).
  define: { "process.env.NODE_ENV": "process.env.NODE_ENV" },
  dts: true,
  // The entry reads other files of the build with `import()`: fixed names, and none left over from an earlier build
  // (`files: ["dist"]` would publish it). `styles.css` is another script's output and stays.
  hash: false,
  clean: ["dist/*.js", "dist/*.d.ts"],
  // ADR 0003 / design ch.13: only the react package is a client module.
  banner: { js: '"use client";' },
});
