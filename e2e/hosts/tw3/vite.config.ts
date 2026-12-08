import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Host fixture "tw3" (owner from stage 2: T2.7). Consumes the built Distill package (dist).
export default defineConfig({
  plugins: [react()],
  server: { port: 5175, strictPort: true, fs: { allow: ["../../.."] } },
  preview: { port: 5175, strictPort: true },
});
