// pnpm db:up: local Postgres for development and tests.
//
// 1. Creates .local/ (0700) with three random passwords (0600): the container superuser, the
//    owner role and the app role; plus the local Better Auth secret and the manage-token pepper.
//    Existing files are left alone. Nothing is ever printed.
// 2. Starts the slatehour-db container (docker-compose.yml) unless --no-start.
// 3. Bootstraps as the superuser, once per database name: the owner role (no superuser, no
//    BYPASSRLS, may create roles), the app role, and the databases <name>, <name>_test and
//    <name>_check (the reference pnpm db:check rebuilds from the migrations) owned by the owner.
//    The SQL goes in on stdin, so passwords never appear in a process list.
//
// SLATEHOUR_DB sets the base database name (default slatehour), e.g. for a throwaway clone.
// After this: `pnpm with-owner-db pnpm db:migrate` and `pnpm with-owner-db pnpm seed`.

import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const dir = path.join(root, ".local");
const CONTAINER = "slatehour-db";
// Database passwords, the local Better Auth secret and the manage-token pepper (64 hex
// characters each for the last two).
const FILES = [
  "postgres-superuser-password",
  "owner-password",
  "app-password",
  "better-auth-secret",
  "token-pepper",
  "cron-secret",
];

const base = process.env.SLATEHOUR_DB ?? "slatehour";
if (!/^[a-z][a-z0-9_]{0,40}$/.test(base)) {
  console.error("SLATEHOUR_DB must be lower-case letters, digits and underscores.");
  process.exit(1);
}

mkdirSync(dir, { recursive: true, mode: 0o700 });
chmodSync(dir, 0o700);
let created = 0;
for (const name of FILES) {
  const file = path.join(dir, name);
  if (existsSync(file)) {
    chmodSync(file, 0o600);
    continue;
  }
  // Hex, so the password needs no escaping in a URL or in SQL.
  const bytes = ["better-auth-secret", "token-pepper", "cron-secret"].includes(name) ? 32 : 24;
  writeFileSync(file, randomBytes(bytes).toString("hex"), { mode: 0o600, flag: "wx" });
  created += 1;
}
console.log(
  created ? `Created ${created} secret file(s) in .local/.` : "Secrets already in .local/.",
);

const read = (name) => readFileSync(path.join(dir, name), "utf8").trim();

if (!process.argv.includes("--no-start")) {
  execFileSync("docker", ["compose", "up", "--detach", "--wait", "db"], {
    cwd: root,
    stdio: "inherit",
  });
}

const sql = `
\\set ON_ERROR_STOP on
\\set owner_pw '${read("owner-password")}'
\\set app_pw '${read("app-password")}'
select 'create role slatehour_owner' where not exists (select from pg_roles where rolname = 'slatehour_owner') \\gexec
alter role slatehour_owner with login nosuperuser nobypassrls nocreatedb createrole noreplication password :'owner_pw';
select 'create role slatehour_app' where not exists (select from pg_roles where rolname = 'slatehour_app') \\gexec
alter role slatehour_app with login nosuperuser nobypassrls nocreatedb nocreaterole noreplication noinherit password :'app_pw';
select 'create database ${base} owner slatehour_owner' where not exists (select from pg_database where datname = '${base}') \\gexec
select 'create database ${base}_test owner slatehour_owner' where not exists (select from pg_database where datname = '${base}_test') \\gexec
select 'create database ${base}_check owner slatehour_owner' where not exists (select from pg_database where datname = '${base}_check') \\gexec
`;

execFileSync(
  "docker",
  ["exec", "-i", CONTAINER, "psql", "-q", "-X", "-U", "postgres", "-d", "postgres"],
  { input: sql, stdio: ["pipe", "ignore", "inherit"] },
);
console.log(
  `Roles ready; databases ${base}, ${base}_test and ${base}_check exist on 127.0.0.1:5433.`,
);
