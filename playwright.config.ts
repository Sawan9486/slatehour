import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { E2E_CRON_SECRET, FAKE_KEYS } from "./tests/e2e/fake-razorpay";

// Runs against a production build on port 3200, so it never meets a dev server on Next's
// default 3000. `pnpm start` honours PORT. Needs the _test database: run it as
// `pnpm with-test-db pnpm test:e2e`. The global setup rebuilds and seeds that database.
const PORT = 3200;

// The app server runs with tests/network-recorder.cjs preloaded, writing here; one file per run
// (workers inherit the variable). tests/e2e/auth.spec.ts asserts nothing left this machine.
process.env.SLATEHOUR_NETWORK_LOG ??= path.join(
  tmpdir(),
  `slatehour-e2e-network-${Date.now()}.log`,
);

process.env.SLATEHOUR_E2E_UPLOADS ??= mkdtempSync(path.join(tmpdir(), "slatehour-e2e-uploads-"));

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // Through with-db without --owner: it drops the DATABASE_ADMIN_URL this runner holds (for the
    // global setup), so the server gets the app role's URL only. tests/e2e/server-env.spec.ts
    // reads the running server's environment to check.
    // `next start` directly, not through pnpm, so the recorder sees only the app.
    command: `node scripts/with-db.mjs --test node_modules/.bin/next start`,
    url: `http://localhost:${PORT}/styleguide`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    env: {
      PORT: String(PORT),
      NEXT_PUBLIC_APP_URL: `http://localhost:${PORT}`,
      DEMO_MODE: "true",
      NEXT_TELEMETRY_DISABLED: "1",
      NODE_OPTIONS: `--require ${path.resolve(import.meta.dirname, "tests/network-recorder.cjs")}`,
      SLATEHOUR_NETWORK_LOG: process.env.SLATEHOUR_NETWORK_LOG,
      // Fake test keys and a fake Razorpay on 127.0.0.1 (tests/e2e/fake-razorpay.ts). Set here so
      // they win over any real test keys in .env.local: the browser tests never reach Razorpay.
      ...FAKE_KEYS,
      CRON_SECRET: E2E_CRON_SECRET,
      // The folder that stands in for the upload store (lib/uploads/storage.ts).
      UPLOADS_DIR: process.env.SLATEHOUR_E2E_UPLOADS,
    },
  },
});
