import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // Use the packages' TypeScript sources (export condition "distill-source") during development.
  resolve: { conditions: ["distill-source"] },
  server: { port: 5173, strictPort: true, fs: { allow: ["../.."] } },
  preview: { port: 5173, strictPort: true },
});
