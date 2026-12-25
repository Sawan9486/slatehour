import path from "node:path";
import { defineConfig } from "vitest/config";

// Integration tests: real Postgres 17. Locally: pnpm with-test-db pnpm test:int
// The global setup refuses any database whose name doesn't end in _test, then rebuilds it.
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    globals: true,
    environment: "node",
    include: ["tests/integration/**/*.test.ts"],
    globalSetup: ["./tests/integration/global-setup.ts"],
    // One file at a time: the files share one database, and some measure the pool.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
