import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

export default defineConfig({
  root: "web",
  // The icon and link preview. Map data stays in public/ and is served by server.js.
  publicDir: "static",
  plugins: [svelte({ configFile: false })],
  build: { outDir: "../dist", emptyOutDir: true, chunkSizeWarningLimit: 1500 },
});
