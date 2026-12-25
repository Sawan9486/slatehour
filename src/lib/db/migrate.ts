import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createPool } from "./client";

export const MIGRATIONS_FOLDER = path.resolve(import.meta.dirname, "../../../db/migrations");

/**
 * Applies pending migrations in db/migrations as the owner role (DATABASE_ADMIN_URL), all in one
 * transaction. Used by `pnpm db:migrate` and by the integration and browser test setup.
 */
export async function migrateDatabase(adminUrl: string): Promise<void> {
  // createPool, so a connection dropped mid-run is reported rather than crashing the process.
  const pool = createPool(adminUrl, { max: 1 });
  try {
    await migrate(drizzle(pool), {
      migrationsFolder: MIGRATIONS_FOLDER,
      migrationsSchema: "drizzle",
      migrationsTable: "__drizzle_migrations",
    });
  } finally {
    await pool.end();
  }
}
