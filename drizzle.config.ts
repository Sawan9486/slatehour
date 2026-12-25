import { defineConfig } from "drizzle-kit";

// drizzle-kit is used to generate migrations from src/lib/db/schema.ts (`pnpm db:generate`).
// Migrations are applied by `pnpm db:migrate` (scripts/db-migrate.ts), not by drizzle-kit.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/lib/db/schema.ts",
  out: "./db/migrations",
  migrations: { schema: "drizzle", table: "__drizzle_migrations" },
  strict: true,
  verbose: true,
});
