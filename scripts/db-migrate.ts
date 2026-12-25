// pnpm db:migrate: applies db/migrations as the owner role. Locally: pnpm with-owner-db pnpm db:migrate
import { migrateDatabase } from "../src/lib/db/migrate.ts";
import { databaseName, requireUrl } from "./script-env.ts";

const adminUrl = requireUrl("DATABASE_ADMIN_URL");
await migrateDatabase(adminUrl);
console.log(`Migrations applied to ${databaseName(adminUrl)}.`);
