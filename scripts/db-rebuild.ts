// pnpm db:rebuild --yes: throws away a LOCAL database's tables and data and rebuilds it from
// db/migrations. For the dev database, which only ever holds demo data:
//   pnpm with-owner-db pnpm db:rebuild --yes && pnpm with-owner-db pnpm seed
// Refuses any server that isn't this machine. Prints nothing about the connection.
import { rebuildDatabase } from "../src/lib/db/rebuild.ts";
import { databaseName, requireUrl } from "./script-env.ts";

if (!process.argv.slice(2).includes("--yes")) {
  console.error("This deletes every table and row in the local database. Add --yes to go ahead.");
  process.exit(2);
}
const adminUrl = requireUrl("DATABASE_ADMIN_URL");
const name = databaseName(adminUrl);
try {
  await rebuildDatabase(adminUrl, name);
} catch (error) {
  console.error(
    error instanceof Error && error.name === "RebuildRefusedError"
      ? error.message
      : "Could not rebuild the database.",
  );
  process.exit(1);
}
console.log(`Rebuilt ${name} from db/migrations. Reseed with pnpm with-owner-db pnpm seed.`);
