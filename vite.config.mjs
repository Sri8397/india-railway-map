import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

export default defineConfig({
  root: "web",
  // Map data and 3D models stay in public/ and are served by server.js.
  publicDir: false,
  plugins: [svelte({ configFile: false })],
  build: { outDir: "../dist", emptyOutDir: true, chunkSizeWarningLimit: 1500 },
});
