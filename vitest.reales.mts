import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/** Pruebas con los archivos reales de tests/fixtures/ (no versionados; se omiten si faltan). */
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/reales/**/*.test.ts"],
    testTimeout: 30_000,
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./", import.meta.url)),
      "server-only": fileURLToPath(new URL("./tests/stubs/server-only.ts", import.meta.url)),
    },
  },
});
