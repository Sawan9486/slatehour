// pnpm db:check (a stale bookings_hold_check): the shape it
// reads covers checks, exclusions, policies, grants and migration hashes, and every kind of drift
// shows up as a difference. The drift is made inside a transaction that is rolled back, on the
// freshly migrated _test database.
import pg from "pg";
import { rebuildDatabase, RebuildRefusedError } from "@/lib/db/rebuild";
import {
  compareSchemaShapes,
  describeDifferences,
  readSchemaShape,
  type SchemaShape,
} from "@/lib/db/schema-check";
import { testDatabaseUrls } from "../test-database";

let client: pg.Client;
let migrated: SchemaShape;

beforeAll(async () => {
  client = new pg.Client({ connectionString: testDatabaseUrls().adminUrl });
  await client.connect();
  migrated = await readSchemaShape(client);
});
afterAll(async () => {
  await client.end();
});

it("reads the objects the migrations make, without the extensions' own functions", () => {
  expect(migrated.get("constraint public.bookings.bookings_hold_check")).toMatch(/^c CHECK/);
  expect(migrated.get("constraint public.bookings.bookings_no_overlap")).toMatch(
    /^x EXCLUDE USING gist/,
  );
  expect(migrated.get("policy public.email_log.tenant_isolation")).toContain("PERMISSIVE ALL");
  expect(migrated.get("relation public.bookings")).toBe(
    "r rls=true force=true owner=slatehour_owner",
  );
  expect(migrated.get("grant public.bookings to slatehour_app")).toBe("INSERT,SELECT,UPDATE");
  expect([...migrated.keys()].some((k) => k.startsWith("function lookup."))).toBe(true);
  expect(migrated.has("extension btree_gist")).toBe(true);
  expect([...migrated.keys()].some((k) => k.startsWith("function public.gbt_"))).toBe(false);
  expect(migrated.has("migration 0000")).toBe(true);
  expect(compareSchemaShapes(migrated, migrated)).toEqual([]);
});

it("reports a changed check, a dropped policy, a new grant, an extra index and an edited migration", async () => {
  await client.query("begin");
  try {
    await client.query(`
      alter table bookings drop constraint bookings_hold_check;
      alter table bookings add constraint bookings_hold_check
        check ((status = 'pending_payment') = (hold_expires_at is not null)) not valid;
      drop policy tenant_isolation on email_log;
      grant delete on bookings to slatehour_app;
      create index drift_extra_idx on clients (created_at);
      update drizzle.__drizzle_migrations set hash = 'edited'
        where created_at = (select min(created_at) from drizzle.__drizzle_migrations);
    `);
    const drifted = await readSchemaShape(client);
    const differences = compareSchemaShapes(migrated, drifted);
    expect(differences.map((d) => `${d.kind} ${d.key}`)).toEqual([
      "changed constraint public.bookings.bookings_hold_check",
      "changed grant public.bookings to slatehour_app",
      "extra index public.drift_extra_idx",
      "changed migration 0000",
      "missing policy public.email_log.tenant_isolation",
    ]);
    const text = describeDifferences(differences).join("\n");
    expect(text).toContain("live:       c CHECK (((status = 'pending_payment'::text) =");
    expect(text).toContain("migrations: c CHECK (((status <> 'pending_payment'::text) OR");
    expect(text).toMatch(/missing {2}policy public\.email_log\.tenant_isolation\n {2}migrations:/);
    expect(text).toMatch(/extra {4}index public\.drift_extra_idx\n {2}live:/);
  } finally {
    await client.query("rollback");
  }
  expect(compareSchemaShapes(migrated, await readSchemaShape(client))).toEqual([]);
});

it("takes a new database's public schema for the owner's, and still reports a lost right on it", async () => {
  await client.query("begin");
  try {
    // How Postgres makes it: owned by the built-in role that stands for the database's owner.
    await client.query("alter schema public owner to pg_database_owner");
    const { rows } = await client.query<{ owner: string }>(
      "select nspowner::regrole::text as owner from pg_namespace where nspname = 'public'",
    );
    expect(rows[0]!.owner).toBe("pg_database_owner");
    expect(compareSchemaShapes(migrated, await readSchemaShape(client))).toEqual([]);
    await client.query("revoke usage on schema public from slatehour_app");
    const differences = compareSchemaShapes(migrated, await readSchemaShape(client));
    expect(differences.map((d) => `${d.kind} ${d.key}`)).toEqual(["changed schema public"]);
  } finally {
    await client.query("rollback");
  }
});

it("rebuilds only the named database, and only on this machine", async () => {
  const { adminUrl, database } = testDatabaseUrls();
  await expect(rebuildDatabase(adminUrl, `${database}_other`)).rejects.toBeInstanceOf(
    RebuildRefusedError,
  );
  const remote = new URL(adminUrl);
  remote.hostname = "db.example.com";
  await expect(rebuildDatabase(remote.toString(), database)).rejects.toThrow(
    "Only a database on this machine can be rebuilt.",
  );
});
