// Rebuilds the _test database (refusing any other name) and seeds both demo tenants for a fixed
// date, so the browser tests see the same rows every run. Run through `pnpm with-test-db`.
import { createDatabase } from "../../src/lib/db/client";
import { seedDemoTenants } from "../../src/lib/seed/run";
import { rebuildTestDatabase } from "../integration/global-setup";
import { testDatabaseUrls } from "../test-database";
import { startFakeRazorpay } from "./fake-razorpay";

export const E2E_SEED_DATE = "2026-05-12";

export default async function setup(): Promise<() => Promise<void>> {
  const razorpay = await startFakeRazorpay();
  const { adminUrl } = testDatabaseUrls();
  await rebuildTestDatabase();
  const db = createDatabase(adminUrl, { max: 1 });
  try {
    await seedDemoTenants(db, E2E_SEED_DATE, { appUrl: "http://localhost:3200" });
  } finally {
    await db.end();
  }
  return () => new Promise((resolve) => razorpay.close(() => resolve()));
}
