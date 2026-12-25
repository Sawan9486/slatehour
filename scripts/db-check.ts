// pnpm db:check: does the live database match what db/migrations builds today?
// Locally: pnpm with-owner-db pnpm db:check. CI runs it after db:migrate.
//
// Rebuilds the reference database <name>_check (created by pnpm db:up, on the same server, owned
// by the owner role) from db/migrations, reads both databases' constraints, indexes, policies,
// grants, functions, triggers, columns and applied migration hashes, and exits 1 on any
// difference. Prints definitions only, never a URL or password.
//
// A difference means the live database was changed outside the migrations, or an applied
// migration was edited. For a local database the fix is `pnpm with-owner-db pnpm db:rebuild --yes`
// and a reseed; a deployed database needs a new migration instead.
import pg from "pg";
import { connectionTarget } from "../src/lib/db/connection-target.ts";
import { rebuildDatabase } from "../src/lib/db/rebuild.ts";
import {
  compareSchemaShapes,
  describeDifferences,
  readSchemaShape,
} from "../src/lib/db/schema-check.ts";
import { databaseName, requireUrl } from "./script-env.ts";

const liveUrl = requireUrl("DATABASE_ADMIN_URL");
const live = connectionTarget(liveUrl);
if (live.database.endsWith("_check")) {
  console.error("DATABASE_ADMIN_URL points at a reference database; point it at the live one.");
  process.exit(2);
}

// The same server and role, the database name swapped. Checked through pg, not the URL text.
const referenceName = `${live.database}_check`;
const url = new URL(liveUrl);
url.pathname = `/${referenceName}`;
for (const key of ["dbname", "database"]) url.searchParams.delete(key);
const referenceUrl = url.toString();
const reference = connectionTarget(referenceUrl);
if (
  reference.database !== referenceName ||
  reference.host !== live.host ||
  reference.port !== live.port
) {
  console.error("Could not point a connection at the reference database on the same server.");
  process.exit(2);
}

async function shapeOf(connectionString: string) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    return await readSchemaShape(client);
  } finally {
    await client.end();
  }
}

try {
  await rebuildDatabase(referenceUrl, referenceName);
  const [expected, actual] = [await shapeOf(referenceUrl), await shapeOf(liveUrl)];
  const differences = compareSchemaShapes(expected, actual);
  if (differences.length === 0) {
    console.log(
      `${databaseName(liveUrl)} matches db/migrations (${expected.size} objects compared).`,
    );
    process.exit(0);
  }
  console.error(
    `${databaseName(liveUrl)} differs from db/migrations in ${differences.length} place(s):\n`,
  );
  for (const line of describeDifferences(differences)) console.error(line);
  process.exit(1);
} catch (error) {
  const code =
    typeof error === "object" && error && "code" in error ? ` (${String(error.code)})` : "";
  const message =
    error instanceof Error && error.name === "RebuildRefusedError" ? error.message : "";
  console.error(
    message || `Could not compare the databases${code}. Has pnpm db:up created ${referenceName}?`,
  );
  process.exit(1);
}
