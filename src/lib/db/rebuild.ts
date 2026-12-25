// Empties a local database (everything the owner role made) and applies every migration again.
// Used by the test setup (the _test database), by `pnpm db:check` (its _check reference
// database) and by `pnpm db:rebuild --yes` (the dev database, which only ever holds demo data).
// Refuses any server that isn't this machine, so a deployed database can never be wiped here.

import pg from "pg";
import { connectionTarget, isLocalHost } from "./connection-target";
import { migrateDatabase } from "./migrate";

export class RebuildRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RebuildRefusedError";
  }
}

/**
 * Drops the drizzle, lookup and public schemas, recreates public and migrates. `expected` is the
 * database name the caller means; the connection must really land there (pg reads the host and
 * database from query parameters too), and on this machine.
 */
export async function rebuildDatabase(adminUrl: string, expected: string): Promise<void> {
  const target = connectionTarget(adminUrl);
  if (target.database !== expected) {
    throw new RebuildRefusedError("The URL points at another database; refusing to rebuild it.");
  }
  if (!isLocalHost(target.host)) {
    throw new RebuildRefusedError("Only a database on this machine can be rebuilt.");
  }
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    const { rows } = await client.query<{ db: string }>("select current_database() as db");
    if (rows[0]?.db !== expected) {
      throw new RebuildRefusedError("Connected to an unexpected database; refusing to rebuild it.");
    }
    await client.query("set client_min_messages = warning");
    await client.query("drop schema if exists drizzle cascade");
    await client.query("drop schema if exists demo cascade");
    await client.query("drop schema if exists lookup cascade");
    await client.query("drop schema if exists public cascade");
    await client.query("create schema public");
  } finally {
    await client.end();
  }
  await migrateDatabase(adminUrl);
}
