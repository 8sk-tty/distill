// Docs site (docs/design/v1/m10.md 3.3). Built and previewed locally, never hosted.
// The library's dist is read here, so `pnpm build` at the root comes first.
import react from "@astrojs/react";
import starlight from "@astrojs/starlight";
import { sidebar } from "./src/sidebar.mjs";
import { defineConfig, passthroughImageService } from "astro/config";

export default defineConfig({
  // No image processing: the default service would need sharp's native code.
  image: { service: passthroughImageService() },
  devToolbar: { enabled: false },
  integrations: [
    starlight({
      title: "Distill",
      locales: { root: { label: "日本語", lang: "ja" } },
      customCss: ["./src/styles/custom.css"],
      sidebar,
      components: { Search: "./src/components/Search.astro" },
    }),
    react(),
  ],
});
