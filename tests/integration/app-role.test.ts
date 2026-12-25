// What slatehour_app must not be able to do, tried for real.
import type { Database } from "@/lib/db/client";
import { appDb, codeOf } from "./helpers";

let app: Database;
beforeAll(() => {
  app = appDb(1);
});
afterAll(async () => {
  await app.end();
});

const DENIED = "42501"; // insufficient_privilege

describe("the app role can't get around row security", () => {
  it.each([
    ["switch to the owner", "set role slatehour_owner"],
    ["switch to the lookup role", "set role slatehour_lookup"],
    ["switch session user", "set session authorization slatehour_owner"],
    ["disable row security", "alter table bookings disable row level security"],
    ["unforce row security", "alter table bookings no force row level security"],
    ["drop the policy", "drop policy tenant_isolation on bookings"],
    ["add a policy", "create policy open on bookings using (true)"],
    ["truncate", "truncate bookings"],
    ["truncate a global table", "truncate job_runs"],
    ["create a function", "create function public.f() returns int language sql as 'select 1'"],
    [
      "create a temporary function",
      "create function pg_temp.f() returns int language sql as 'select 1'",
    ],
    [
      "create a function in lookup",
      "create function lookup.f() returns int language sql as 'select 1'",
    ],
    ["create a table", "create table public.x (id int)"],
    ["create a temporary table", "create temp table x (id int)"],
    ["create a schema", "create schema x"],
    ["give itself BYPASSRLS", "alter role slatehour_app bypassrls"],
    [
      "insert a tenant",
      "insert into tenants (slug, name, timezone, address, accent_hex) values ('evil', 'E', 'UTC/X', '{}', '#000000')",
    ],
    ["delete tenants", "delete from tenants"],
    ["change a tenant's slug", "update tenants set slug = 'taken'"],
    ["change is_demo", "update tenants set is_demo = false"],
    ["delete bookings", "delete from bookings"],
    ["delete clients", "delete from clients"],
    ["rewrite history", "update booking_events set type = 'x'"],
    // Sign-in tables (0006): users are read-only to the app, sessions can't be changed (only made
    // and ended), accounts are read-only, verifications can't be edited.
    ["create a user", "insert into users (email) values ('new@example.com')"],
    ["change a user's email", "update users set email = 'x@example.com'"],
    ["mark itself verified", "update users set email_verified = true"],
    ["delete users", "delete from users"],
    ["extend a session", "update sessions set expires_at = now() + interval '1 year'"],
    [
      "write accounts",
      "insert into accounts (user_id, account_id, provider_id) values (gen_random_uuid(), 'x', 'credential')",
    ],
    ["edit a verification", "update verifications set expires_at = now() + interval '1 year'"],
    [
      "write memberships",
      "insert into memberships (tenant_id, user_id, role) values (gen_random_uuid(), gen_random_uuid(), 'owner')",
    ],
    ["read the migrations table", "select * from drizzle.__drizzle_migrations"],
    [
      "replace a lookup function",
      "create or replace function lookup.tenant_public_by_slug(p_slug text) returns int language sql as 'select 1'",
    ],
    ["copy to a program", "copy bookings to program 'cat'"],
  ])("can't %s", async (_label, statement) => {
    const client = await app.pool.connect();
    try {
      await client.query("begin");
      expect(await codeOf(client.query(statement))).toBe(DENIED);
    } finally {
      await client.query("rollback");
      client.release();
    }
  });
});
