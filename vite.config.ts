import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  resolve: {
    alias: {
      // Avoid emitting a duplicate 14.8 MB .wasm asset under docs/assets/; runtime loads from public/wasm/.
      "onnxruntime-web/wasm": resolve(
        import.meta.dirname,
        "node_modules/onnxruntime-web/dist/ort.wasm.min.mjs",
      ),
    },
  },
  build: {
    outDir: "docs",
    emptyOutDir: true,
    target: "es2022",
    sourcemap: false,
  },
});
