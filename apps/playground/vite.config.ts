import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Port per worktree: PLAYGROUND_PORT (default 5173). e2e starts its own server on that port.
const port = Number(process.env.PLAYGROUND_PORT ?? 5173);

export default defineConfig({
  plugins: [react()],
  // Use the packages' TypeScript sources (export condition "distill-source"): no build needed
  // for JS. The stylesheet still comes from the built dist/styles.css (predev builds it).
  resolve: { conditions: ["distill-source"] },
  server: { port, strictPort: true, fs: { allow: ["../.."] } },
  preview: { port, strictPort: true },
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        e2e: resolve(import.meta.dirname, "e2e.html"),
        "e2e-print": resolve(import.meta.dirname, "e2e-print.html"),
        "e2e-scroll": resolve(import.meta.dirname, "e2e-scroll.html"),
        parts: resolve(import.meta.dirname, "parts.html"),
      },
    },
  },
});
