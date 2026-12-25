// pnpm with-db <command…>        the local dev database (slatehour), app role only: for
//                                 `pnpm dev` and `pnpm start`
// pnpm with-owner-db <command…>  the same plus the owner role: for db:migrate and seed only
// pnpm with-test-db <command…>   the test database (slatehour_test) plus the owner role, for
//                                 the test runners (they rebuild and seed it)
//
// Sets DATABASE_URL (app role), DATABASE_ADMIN_URL (owner role, only with --owner),
// BETTER_AUTH_SECRET, TOKEN_PEPPER (manage links), CRON_SECRET (scheduled jobs), BETTER_AUTH_TELEMETRY=0 and, if unset,
// NEXT_PUBLIC_APP_URL from the files in
// .local/ (created by `pnpm db:up`). Without
// --owner an inherited DATABASE_ADMIN_URL is removed, so an app server started through this
// (also by Playwright) never holds the owner's URL. Prints nothing about them. SLATEHOUR_DB
// changes the base database name.

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const flags = new Set();
while (args[0]?.startsWith("--")) flags.add(args.shift());
const test = flags.has("--test");
const owner = flags.has("--owner");
const command = args;
if (command.length === 0) {
  console.error("Usage: pnpm with-db | with-owner-db | with-test-db <command> [args…]");
  process.exit(2);
}

function password(name) {
  try {
    return readFileSync(path.join(root, ".local", name), "utf8").trim();
  } catch {
    console.error(`.local/${name} is missing. Run pnpm db:up first.`);
    process.exit(1);
  }
}

const base = process.env.SLATEHOUR_DB ?? "slatehour";
const database = test ? `${base}_test` : base;
const host = process.env.SLATEHOUR_DB_HOST ?? "127.0.0.1:5433";
const url = (role, pw) => `postgres://${role}:${pw}@${host}/${database}`;

const env = {
  ...process.env,
  DATABASE_URL: url("slatehour_app", password("app-password")),
  NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3200",
  BETTER_AUTH_SECRET: password("better-auth-secret"),
  TOKEN_PEPPER: password("token-pepper"),
  CRON_SECRET: process.env.CRON_SECRET ?? password("cron-secret"),
  BETTER_AUTH_TELEMETRY: "0",
};
delete env.DATABASE_ADMIN_URL;
if (owner) env.DATABASE_ADMIN_URL = url("slatehour_owner", password("owner-password"));

const result = spawnSync(command[0], command.slice(1), {
  stdio: "inherit",
  env,
  cwd: process.cwd(),
});
if (result.error) {
  console.error(`Could not run ${command[0]}.`);
  process.exit(1);
}
process.exit(result.status ?? 1);
