// The seed against real Postgres: rows read back follow the rules, the volumes hold, a second run
// gives identical rows, token hashes are random and unique, only demo tenants are replaced, and
// Fixture Studio's numbers come out of SQL exactly.
import { asc, eq, sql } from "drizzle-orm";
import type { Database, Tx } from "@/lib/db/client";
import {
  bookingEvents,
  bookings,
  breaks,
  clients,
  memberships,
  services,
  staff,
  staffServices,
  tenants,
  timeOff,
  workingHours,
} from "@/lib/db/schema";
import { unusableTokenHash } from "@/lib/booking/tokens";
import { localToUtc } from "@/lib/dates";
import { seedProblems, seedStats } from "@/lib/seed/check";
import { JUNIPER, STONECROP } from "@/lib/seed/data";
import { generateFixtureSeed } from "@/lib/seed/fixture";
import { SEED_NOW_LOCAL, type SeedRows } from "@/lib/seed/generate";
import { seedDemoTenants, writeTenantSeed } from "@/lib/seed/run";
import { stableUuid } from "@/lib/seed/random";
import {
  OWNER_INBOX_MEMBERSHIP_ID,
  OWNER_INBOX_USER_ID,
  OwnerInboxError,
} from "@/lib/seed/owner-inbox";
import { membershipsForUser } from "@/lib/db/lookup";
import { adminDb, appDb, createMiniTenant, type MiniTenant } from "./helpers";

const TODAY = "2026-05-12";
let admin: Database;
let app: Database;
let bystander: MiniTenant;

beforeAll(async () => {
  admin = adminDb();
  app = appDb();
  // A tenant that isn't a demo tenant: the seed must leave it alone.
  bystander = await createMiniTenant(admin, "not-a-demo");
  await seedDemoTenants(admin, TODAY);
}, 120_000);
afterAll(async () => {
  await app.end();
  await admin.end();
});

/** Everything of one tenant, read back the way the app reads it. */
async function readBack(db: Database, tenantId: string): Promise<SeedRows> {
  return db.withTenant(tenantId, async (tx: Tx) => ({
    tenant: (await tx.select().from(tenants))[0]!,
    staff: await tx.select().from(staff).orderBy(asc(staff.id)),
    services: await tx.select().from(services).orderBy(asc(services.id)),
    staffServices: await tx
      .select()
      .from(staffServices)
      .orderBy(asc(staffServices.staffId), asc(staffServices.serviceId)),
    workingHours: await tx.select().from(workingHours).orderBy(asc(workingHours.id)),
    breaks: await tx.select().from(breaks).orderBy(asc(breaks.id)),
    timeOff: await tx.select().from(timeOff).orderBy(asc(timeOff.id)),
    clients: await tx.select().from(clients).orderBy(asc(clients.id)),
    memberships: await tx.select().from(memberships).orderBy(asc(memberships.id)),
    bookings: await tx.select().from(bookings).orderBy(asc(bookings.id)),
    events: await tx.select().from(bookingEvents).orderBy(asc(bookingEvents.id)),
  }));
}

const withoutTokens = (rows: SeedRows) => ({
  ...rows,
  bookings: rows.bookings.map(({ manageTokenHash: _hash, ...rest }) => rest),
});

describe.each([
  [JUNIPER, { clients: 420, past: 1250, future: 190 }],
  [STONECROP, { clients: 310, past: 780, future: 145 }],
])("$name in the database", (def, volumes) => {
  const tenantId = stableUuid(`${def.slug}/tenant`);
  const now = localToUtc(TODAY, SEED_NOW_LOCAL, def.timezone)!;

  it("follows the rules: hours, breaks, time off, no overlaps, deposits, services", async () => {
    const rows = await readBack(app, tenantId);
    expect(rows.bookings.length).toBeGreaterThan(900);
    expect(seedProblems(rows, def.timezone, now)).toEqual([]);
  });

  it("matches the volumes table (past within 5%, future within 10%)", async () => {
    const s = seedStats(await readBack(app, tenantId), now, def.cancellationWindowHours);
    expect(s.clients).toBe(volumes.clients);
    expect(Math.abs(s.past - volumes.past) / volumes.past).toBeLessThanOrEqual(0.05);
    expect(Math.abs(s.future - volumes.future) / volumes.future).toBeLessThanOrEqual(0.1);
    // Four each (DEMO_DATA.md "Time off": Ben has two Friday courses in the future range).
    expect(s.timeOff).toBe(4);
  });

  it("is a demo tenant the app can resolve by slug", async () => {
    const { rows } = await app.pool.query<{ id: string }>(
      "select id from lookup.tenant_public_by_slug($1)",
      [def.slug],
    );
    expect(rows).toEqual([{ id: tenantId }]);
    const [t] = await admin.withTenant(tenantId, (tx) => tx.select().from(tenants));
    expect(t!.isDemo).toBe(true);
  });
});

describe("across both tenants", () => {
  it("exactly one pending hold, expiring 30 minutes after the seed's now", async () => {
    const holds = [];
    for (const def of [JUNIPER, STONECROP]) {
      const tenantId = stableUuid(`${def.slug}/tenant`);
      holds.push(
        ...(await app.withTenant(tenantId, (tx) =>
          tx.select().from(bookings).where(eq(bookings.status, "pending_payment")),
        )),
      );
    }
    expect(holds).toHaveLength(1);
    const now = localToUtc(TODAY, SEED_NOW_LOCAL, JUNIPER.timezone)!;
    expect(holds[0]!.holdExpiresAt!.getTime() - now.getTime()).toBe(30 * 60_000);
  });

  it("running it twice gives identical rows; token hashes are new, random and unique", async () => {
    const ids = [JUNIPER, STONECROP].map((d) => stableUuid(`${d.slug}/tenant`));
    const first = await Promise.all(ids.map((id) => readBack(admin, id)));
    await seedDemoTenants(admin, TODAY);
    const second = await Promise.all(ids.map((id) => readBack(admin, id)));

    expect(second.map(withoutTokens)).toEqual(first.map(withoutTokens));

    const hashes = (runs: SeedRows[]) =>
      runs.flatMap((r) => r.bookings.map((b) => (b.manageTokenHash as Buffer).toString("hex")));
    const [h1, h2] = [hashes(first), hashes(second)];
    expect(new Set(h1).size).toBe(h1.length);
    expect(h1.every((h) => h.length === 64)).toBe(true);
    expect(h2.filter((h) => h1.includes(h))).toEqual([]);
  });

  it("left the tenant that isn't a demo alone", async () => {
    const rows = await admin.withTenant(bystander.id, (tx) => tx.select().from(bookings));
    expect(rows.map((r) => r.id)).toEqual([bystander.bookingId]);
  });

  it("refuses to replace a tenant that isn't a demo tenant", async () => {
    const fixture = generateFixtureSeed(unusableTokenHash);
    const id = fixture.tenant.id!;
    await admin.withTenant(id, (tx) =>
      tx.insert(tenants).values({ ...fixture.tenant, isDemo: false }),
    );
    await expect(writeTenantSeed(admin, fixture)).rejects.toThrow(/isn't a demo tenant/);
    const [still] = await admin.withTenant(id, (tx) => tx.select().from(tenants));
    expect(still!.isDemo).toBe(false);
    await admin.withTenant(id, (tx) => tx.delete(tenants).where(eq(tenants.id, id)));
  });
});

describe("Fixture Studio's numbers (DEMO_DATA.md section 4)", () => {
  it("come out of SQL exactly", async () => {
    const fixture = generateFixtureSeed(unusableTokenHash);
    await writeTenantSeed(admin, fixture);
    const r = await app.withTenant(fixture.tenant.id!, (tx) =>
      tx.execute<Record<string, number>>(sql`
        select
          count(*) filter (where status = 'completed')::int as completed,
          count(*) filter (where status = 'completed' and price_cents = 6000)::int as completed_a,
          coalesce(sum(price_cents) filter (where status = 'completed'), 0)::int as revenue_cents,
          count(*) filter (where status = 'no_show')::int as no_shows,
          count(*) filter (where status = 'canceled')::int as canceled,
          count(*) filter (where status in ('completed', 'no_show', 'confirmed'))::int as bookings_metric,
          count(*) filter (where deposit_status in ('paid', 'forfeited', 'refunded'))::int as deposits_paid,
          coalesce(sum(deposit_cents) filter (where deposit_status in ('paid', 'forfeited', 'refunded')), 0)::int as deposits_cents,
          coalesce(sum(deposit_cents) filter (where deposit_status = 'refunded'), 0)::int as refunded_cents,
          count(*) filter (where start_at >= '2026-03-01T06:00:00Z' and start_at < '2026-04-01T05:00:00Z')::int as in_march
        from bookings`),
    );
    const n = r.rows[0]!;
    expect(n).toEqual({
      completed: 15,
      completed_a: 5,
      revenue_cents: 130_000,
      no_shows: 2,
      canceled: 3,
      bookings_metric: 17,
      deposits_paid: 13,
      deposits_cents: 26_000,
      refunded_cents: 2_000,
      in_march: 20,
    });
    expect(Math.round((1000 * n.no_shows!) / n.bookings_metric!) / 10).toBe(11.8);
    expect((n.deposits_cents! - n.refunded_cents!) / 100).toBe(240);
  });
});

describe("the owner-inbox account (OWNER_INBOX)", () => {
  const juniperId = stableUuid(`${JUNIPER.slug}/tenant`);
  const stonecropId = stableUuid(`${STONECROP.slug}/tenant`);
  const fakeInbox = "owner-inbox-seed@example.com";

  const userRows = async () =>
    (
      await admin.pool.query<{ id: string; email: string; email_verified: boolean }>(
        "select id, email, email_verified from users where id = $1 or email = $2",
        [OWNER_INBOX_USER_ID, fakeInbox],
      )
    ).rows;

  afterAll(async () => {
    await admin.pool.query("delete from users where email = $1 and id <> $2", [
      fakeInbox,
      OWNER_INBOX_USER_ID,
    ]);
    await seedDemoTenants(admin, TODAY); // back to the default: no owner-inbox user
  });

  it("doesn't exist when OWNER_INBOX isn't set", async () => {
    await seedDemoTenants(admin, TODAY, { ownerInbox: undefined });
    expect(await userRows()).toEqual([]);
    expect(await membershipsForUser(app.pool, OWNER_INBOX_USER_ID)).toEqual([]);
    await seedDemoTenants(admin, TODAY, { ownerInbox: "   " }); // blank counts as unset
    expect(await userRows()).toEqual([]);
  });

  it("is a verified owner of Juniper Row only, and a reseed keeps the same rows", async () => {
    // Messy case and spaces, as an env file might hold it.
    await seedDemoTenants(admin, TODAY, { ownerInbox: `  ${fakeInbox.toUpperCase()} ` });
    const first = await userRows();
    expect(first).toEqual([{ id: OWNER_INBOX_USER_ID, email: fakeInbox, email_verified: true }]);
    const access = await membershipsForUser(app.pool, OWNER_INBOX_USER_ID);
    expect(access).toEqual([
      {
        tenantId: juniperId,
        tenantSlug: "juniper-row",
        tenantName: JUNIPER.name,
        role: "owner",
        staffId: null,
      },
    ]);
    expect(access.some((m) => m.tenantId === stonecropId)).toBe(false);

    // The nightly reset runs the same seed: same user, same single membership.
    await seedDemoTenants(admin, TODAY, { ownerInbox: fakeInbox });
    expect(await userRows()).toEqual(first);
    const juniperMembers = await admin.withTenant(juniperId, (tx) =>
      tx.select().from(memberships).where(eq(memberships.userId, OWNER_INBOX_USER_ID)),
    );
    expect(juniperMembers.map((m) => m.id)).toEqual([OWNER_INBOX_MEMBERSHIP_ID]);
  });

  it("is removed, with its sessions, when OWNER_INBOX is unset again", async () => {
    await seedDemoTenants(admin, TODAY, { ownerInbox: fakeInbox });
    await admin.pool.query(
      `insert into sessions (user_id, token, expires_at) values ($1, 'fake-seed-session', now() + interval '1 hour')`,
      [OWNER_INBOX_USER_ID],
    );
    await seedDemoTenants(admin, TODAY);
    expect(await userRows()).toEqual([]);
    const { rows } = await admin.pool.query("select 1 from sessions where user_id = $1", [
      OWNER_INBOX_USER_ID,
    ]);
    expect(rows).toEqual([]);
  });

  it("signs out the old address when OWNER_INBOX changes, and only then", async () => {
    const sessionsLeft = async () =>
      (
        await admin.pool.query<{ token: string }>(
          "select token from sessions where user_id = $1 order by token",
          [OWNER_INBOX_USER_ID],
        )
      ).rows.map((r) => r.token);
    const otherInbox = "owner-inbox-other@example.com";

    await seedDemoTenants(admin, TODAY, { ownerInbox: fakeInbox });
    await admin.pool.query(
      `insert into sessions (user_id, token, expires_at) values ($1, 'fake-same-address', now() + interval '1 hour')`,
      [OWNER_INBOX_USER_ID],
    );
    // Same address (any case or spacing): the session stays.
    await seedDemoTenants(admin, TODAY, { ownerInbox: ` ${fakeInbox.toUpperCase()}` });
    expect(await sessionsLeft()).toEqual(["fake-same-address"]);

    // A different address: the old address's session is gone, the user now has the new one.
    await seedDemoTenants(admin, TODAY, { ownerInbox: otherInbox });
    expect(await sessionsLeft()).toEqual([]);
    const { rows } = await admin.pool.query<{ email: string }>(
      "select email from users where id = $1",
      [OWNER_INBOX_USER_ID],
    );
    expect(rows).toEqual([{ email: otherInbox }]);

    // A session opened with the new address survives the next reseed with it.
    await admin.pool.query(
      `insert into sessions (user_id, token, expires_at) values ($1, 'fake-new-address', now() + interval '1 hour')`,
      [OWNER_INBOX_USER_ID],
    );
    await seedDemoTenants(admin, TODAY, { ownerInbox: otherInbox });
    expect(await sessionsLeft()).toEqual(["fake-new-address"]);
  });

  it("refuses an invalid address, a demo account's address, or one another user has", async () => {
    await expect(seedDemoTenants(admin, TODAY, { ownerInbox: "not-an-email" })).rejects.toThrow(
      OwnerInboxError,
    );
    await expect(
      seedDemoTenants(admin, TODAY, { ownerInbox: "Owner@Example.com" }),
    ).rejects.toThrow(/demo accounts/);

    await admin.pool.query("insert into users (email, email_verified) values ($1, false)", [
      fakeInbox,
    ]);
    await expect(seedDemoTenants(admin, TODAY, { ownerInbox: fakeInbox })).rejects.toThrow(
      /Another user already has/,
    );
    const { rows } = await admin.pool.query<{ email_verified: boolean }>(
      "select email_verified from users where email = $1",
      [fakeInbox],
    );
    expect(rows).toEqual([{ email_verified: false }]); // untouched
  });
});
