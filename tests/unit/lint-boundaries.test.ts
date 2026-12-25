// @vitest-environment node
// Lints planted files (never written to disk) at real paths to prove the database boundary rules
// in eslint.config.mjs fire, and don't fire where they shouldn't.
import path from "node:path";
import { ESLint } from "eslint";

const root = path.resolve(import.meta.dirname, "../..");
const eslint = new ESLint({ cwd: root });

async function ruleIds(file: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: path.join(root, file) });
  return (result?.messages ?? []).map((m) => m.ruleId ?? "parse-error");
}

const raw = "slatehour/no-raw-db";
const admin = "slatehour/no-admin-url";
const setting = "slatehour/no-tenant-setting";
const authPoolRule = "slatehour/no-auth-pool";

describe("database boundary lint", { timeout: 60_000 }, () => {
  it.each([
    ['import pg from "pg";'],
    ['import { Pool } from "pg";'],
    ['import { drizzle } from "drizzle-orm/node-postgres";'],
    ['import { createDatabase } from "@/lib/db/client";'],
    ['import { tenantPublicBySlug } from "@/lib/db/lookup";'],
    ['import { migrateDatabase } from "@/lib/db/migrate";'],
    ['import { createDatabase } from "../../../lib/db/client";'],
    ['export { createPool } from "@/lib/db/client";'],
    ['const m = await import("@/lib/db/client");\nexport default m;'],
    ['const pg = require("pg");\nexport default pg;'],
  ])("rejects %s in src/app", async (code) => {
    expect(await ruleIds("src/app/b/[slug]/planted.ts", code)).toContain(raw);
  });

  it("allows the guarded entry point, the schema and the value lists", async () => {
    const code = [
      'import { withTenant } from "@/lib/db";',
      'import { bookings } from "@/lib/db/schema";',
      'import { BOOKING_STATUSES } from "@/lib/db/values";',
      "export { withTenant, bookings, BOOKING_STATUSES };",
    ].join("\n");
    expect(await ruleIds("src/app/b/[slug]/planted.ts", code)).not.toContain(raw);
  });

  it("allows the raw client inside src/lib/db", async () => {
    const code = 'import pg from "pg";\nexport default pg;';
    expect(await ruleIds("src/lib/db/planted.ts", code)).not.toContain(raw);
  });

  it("rejects the raw client in other lib folders", async () => {
    const code = 'import { createDatabase } from "../db/client";\nexport default createDatabase;';
    expect(await ruleIds("src/lib/booking/planted.ts", code)).toContain(raw);
  });

  it.each([
    ["process.env.DATABASE_ADMIN_URL", "export const u = process.env.DATABASE_ADMIN_URL;"],
    [
      "env.DATABASE_ADMIN_URL",
      'import { env } from "@/env";\nexport const u = env.DATABASE_ADMIN_URL;',
    ],
    ["a string key", 'export const u = process.env["DATABASE_ADMIN_URL"];'],
  ])("rejects reading DATABASE_ADMIN_URL in src/app (%s)", async (_label, code) => {
    expect(await ruleIds("src/app/planted.ts", code)).toContain(admin);
  });

  it.each([
    [
      "a sql template",
      'import { sql } from "drizzle-orm";\nexport const q = sql`select set_config(\'app.tenant_id\', ${"x"}, false)`;',
    ],
    ["a string", "export const q = \"select current_setting('app.tenant_id')\";"],
    ["set_config in any case", "export const q = \"SELECT SET_CONFIG('x', 'y', false)\";"],
    ["a template literal", "export const q = `reset app.tenant_id`;"],
  ])("rejects the tenant setting outside src/lib/db (%s)", async (_label, code) => {
    expect(await ruleIds("src/lib/booking/planted.ts", code)).toContain(setting);
    expect(await ruleIds("src/app/planted.ts", code)).toContain(setting);
  });

  it("allows the tenant setting inside src/lib/db", async () => {
    const code = "export const q = \"select set_config('app.tenant_id', $1, true)\";";
    expect(await ruleIds("src/lib/db/planted.ts", code)).not.toContain(setting);
  });
});

describe("auth pool lint", { timeout: 60_000 }, () => {
  const code = 'import { authPool } from "@/lib/db";\nexport const p = authPool();';

  it.each([
    "src/app/dashboard/planted.ts",
    "src/lib/booking/planted.ts",
    "src/components/planted.tsx",
  ])("rejects authPool in %s", async (file) => {
    expect(await ruleIds(file, code)).toContain(authPoolRule);
  });

  it("allows it in src/lib/auth and src/lib/db", async () => {
    expect(await ruleIds("src/lib/auth/planted.ts", code)).not.toContain(authPoolRule);
    expect(await ruleIds("src/lib/db/planted.ts", code)).not.toContain(authPoolRule);
  });
});
