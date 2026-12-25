import { rebuildDatabase } from "../../src/lib/db/rebuild";
import { testDatabaseUrls } from "../test-database";

/** Empties the _test database (everything the owner made) and applies every migration. */
export async function rebuildTestDatabase(): Promise<void> {
  const { adminUrl, database } = testDatabaseUrls();
  await rebuildDatabase(adminUrl, database);
}

export default async function setup(): Promise<void> {
  await rebuildTestDatabase();
}
