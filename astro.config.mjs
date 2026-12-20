import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import tailwindcss from "@tailwindcss/vite";

import { resolve } from "node:path";

const headers = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Cross-Origin-Resource-Policy": "same-origin",
};
export default defineConfig({
  // Keep the original HTML prototypes outside Astro's routing root.
  root: resolve("src"),
  srcDir: resolve("src"),
  cacheDir: resolve("node_modules") + "/.astro",
  output: "static",
  compressHTML: false,
  server: { headers },
  devToolbar: { enabled: false },
  publicDir: resolve(".staged"),
  outDir: resolve("dist"),
  build: { format: "directory" },
  integrations: [react()],
  vite: {
    cacheDir: resolve("node_modules") + "/.vite",
    plugins: [tailwindcss()],
    server: {
      headers,
      fs: {
        allow: [resolve("src"), resolve("node_modules"), resolve(".staged")],
      },
    },
    preview: { headers },
  },
});
