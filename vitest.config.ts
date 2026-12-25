import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: ["./tests/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}", "tests/unit/**/*.test.{ts,tsx}"],
    pool: "forks",
    maxWorkers: 2,
    // The coverage gate (ARCHITECTURE.md section 9). `pnpm test` turns it on, so CI
    // fails below these numbers; a single-file run (pnpm vitest run some.test.ts) skips it.
    coverage: {
      provider: "v8",
      include: ["src/lib/availability/**", "src/lib/booking/**"],
      exclude: ["**/*.test.{ts,tsx}", "src/lib/availability/test-helpers.ts"],
      reporter: ["text"],
      thresholds: {
        "src/lib/availability/**": { lines: 95, branches: 95 },
        "src/lib/booking/**": { lines: 90, branches: 90 },
      },
    },
  },
});
