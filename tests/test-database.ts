// Guards for anything that rebuilds or fills a database in tests: only names ending in _test,
// and both URLs on the same server, as pg resolves them (query parameters can move the host).
import { connectionTarget } from "../src/lib/db/connection-target";

/** The database pg will open (query parameters and PG* variables included). */
export function databaseNameOf(url: string): string {
  return connectionTarget(url).database;
}

export function testDatabaseUrls(env: Record<string, string | undefined> = process.env): {
  appUrl: string;
  adminUrl: string;
  database: string;
} {
  const appUrl = env.DATABASE_URL?.trim();
  const adminUrl = env.DATABASE_ADMIN_URL?.trim();
  if (!appUrl || !adminUrl) {
    throw new Error(
      "DATABASE_URL and DATABASE_ADMIN_URL must be set. Locally: pnpm with-test-db pnpm test:int",
    );
  }
  const database = databaseNameOf(appUrl);
  if (!database.endsWith("_test")) {
    throw new Error(`Refusing to run tests against "${database}": the name must end in _test.`);
  }
  const app = connectionTarget(appUrl);
  const admin = connectionTarget(adminUrl);
  if (admin.database !== database || admin.host !== app.host || admin.port !== app.port) {
    throw new Error("DATABASE_URL and DATABASE_ADMIN_URL must point at the same test database.");
  }
  return { appUrl, adminUrl, database };
}
