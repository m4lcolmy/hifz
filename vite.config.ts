import { defineConfig } from "vite";

// `base: "./"` so the same build loads from the dev server, from Electron's
// app:// protocol and, later, from a Capacitor WebView.
export default defineConfig({
  base: "./",
  build: { target: "es2022", chunkSizeWarningLimit: 2000 },
  // onnxruntime-web loads its own .wasm from public/tilawa/runtime; it must not be pre-bundled.
  optimizeDeps: { exclude: ["onnxruntime-web"] },
  test: { environment: "node", include: ["tests/**/*.test.ts"] },
});
