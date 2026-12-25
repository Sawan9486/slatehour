// Against real Postgres as the app role: the clients list's tallies, search and
// pages, staff limited to the clients and bookings that are theirs, a client's record, and
// clients unique per tenant by email with case ignored.
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Database } from "@/lib/db/client";
import { clients, tenants } from "@/lib/db/schema";
import { clientRecord, clientsPage } from "@/lib/dashboard/clients";
import { adminDb, appDb, createMiniTenant, insertBooking, type MiniTenant } from "./helpers";

let admin: Database;
let app: Database;
let t: MiniTenant;
let other: MiniTenant;

const page = (q: string | null, onlyStaffId: string | null = null, n = 1) =>
  app.withTenant(t.id, (tx) => clientsPage(tx, { q, page: n, onlyStaffId }));

beforeAll(async () => {
  admin = adminDb();
  app = appDb(4);
  // The mini tenant has "One Client" and "Two Client", and one confirmed booking for One with
  // the first person on 2 June 2026.
  t = await createMiniTenant(admin, `cl-${randomUUID().slice(0, 8)}`);
  other = await createMiniTenant(admin, `cl-o-${randomUUID().slice(0, 8)}`);
  const [s0, s1] = t.staffIds;
  const [one, two] = t.clientIds;
  await admin.withTenant(t.id, async (tx) => {
    const add = (
      staffId: string,
      clientId: string,
      start: string,
      status: "completed" | "no_show" | "canceled",
    ) =>
      insertBooking(tx, {
        tenantId: t.id,
        staffId,
        serviceId: t.serviceIds.plain,
        clientId,
        start: new Date(start),
        status,
      });
    await add(s0, one, "2026-04-01T15:00:00Z", "completed");
    await add(s0, one, "2026-05-01T15:00:00Z", "completed");
    await add(s1, one, "2026-05-08T15:00:00Z", "no_show");
    await add(s0, one, "2026-05-09T15:00:00Z", "canceled");
    await add(s1, two, "2026-03-03T15:00:00Z", "completed");
  });
});
afterAll(async () => {
  for (const x of [t, other]) {
    await admin.withTenant(x.id, (tx) => tx.delete(tenants).where(eq(tenants.id, x.id)));
  }
  await app.end();
  await admin.end();
});

describe("clientsPage", () => {
  it("lists by last name with visits (completed), last visit and no-shows", async () => {
    const r = await page(null);
    expect(r.total).toBe(2);
    expect(r.rows.map((c) => c.name)).toEqual(["One Client", "Two Client"]);
    expect(r.rows[0]).toMatchObject({
      visits: 2,
      noShows: 1,
      lastVisitIso: "2026-05-01T15:00:00.000Z",
    });
    expect(r.rows[1]).toMatchObject({
      visits: 1,
      noShows: 0,
      lastVisitIso: "2026-03-03T15:00:00.000Z",
    });
  });

  it("finds a phone number however it is typed", async () => {
    await admin.withTenant(t.id, (tx) =>
      tx.update(clients).set({ phone: "+15125550128" }).where(eq(clients.id, t.clientIds[1])),
    );
    for (const q of ["(512) 555-0128", "512.555.0128", "555 0128", "+1 512 555 0128", "0128"]) {
      expect(
        (await page(q)).rows.map((c) => c.name),
        q,
      ).toEqual(["Two Client"]);
    }
    for (const q of ["(512) 555-0129", "28", "()"]) expect((await page(q)).total, q).toBe(0);
    await admin.withTenant(t.id, (tx) =>
      tx.update(clients).set({ phone: null }).where(eq(clients.id, t.clientIds[1])),
    );
  });

  it("searches name, email and phone; typed wildcards mean themselves", async () => {
    expect((await page("two cl")).rows.map((c) => c.name)).toEqual(["Two Client"]);
    expect((await page(`ONE@${t.slug}`)).total).toBe(1);
    expect((await page("%")).total).toBe(0);
    expect((await page("nobody")).rows).toEqual([]);
  });

  it("clamps a page past the end", async () => {
    const r = await page(null, null, 9);
    expect(r.page).toBe(1);
    expect(r.rows).toHaveLength(2);
  });

  it("gives staff their own clients, counted over their own bookings", async () => {
    const first = await page(null, t.staffIds[0]);
    expect(first.rows.map((c) => c.name)).toEqual(["One Client"]);
    expect(first.rows[0]).toMatchObject({ visits: 2, noShows: 0 });
    const second = await page(null, t.staffIds[1]);
    expect(second.rows.map((c) => [c.name, c.visits, c.noShows])).toEqual([
      ["One Client", 0, 1],
      ["Two Client", 1, 0],
    ]);
  });

  it("sees nothing of another business", async () => {
    const r = await app.withTenant(other.id, (tx) =>
      clientsPage(tx, { q: null, page: 1, onlyStaffId: null }),
    );
    expect(r.rows.map((c) => c.email).every((e) => e.endsWith(`@${other.slug}.example.com`))).toBe(
      true,
    );
  });
});

describe("clientRecord", () => {
  it("has every booking, newest first, for the owner; only their own for staff", async () => {
    const all = await app.withTenant(t.id, (tx) =>
      clientRecord(tx, { id: t.clientIds[0], onlyStaffId: null }),
    );
    expect(all!.bookings).toHaveLength(5);
    const starts = all!.bookings.map((b) => b.startIso);
    expect([...starts].sort().reverse()).toEqual(starts);
    const mine = await app.withTenant(t.id, (tx) =>
      clientRecord(tx, { id: t.clientIds[0], onlyStaffId: t.staffIds[1] }),
    );
    expect(mine!.bookings.map((b) => b.status)).toEqual(["no_show"]);
  });

  it("is null for a client who never booked with this staff member, and for another business's", async () => {
    const notMine = await app.withTenant(t.id, (tx) =>
      clientRecord(tx, { id: t.clientIds[1], onlyStaffId: t.staffIds[0] }),
    );
    expect(notMine).toBeNull();
    const foreign = await app.withTenant(t.id, (tx) =>
      clientRecord(tx, { id: other.clientIds[0], onlyStaffId: null }),
    );
    expect(foreign).toBeNull();
  });
});

describe("one client per email", () => {
  it("refuses a second client whose email differs only in case", async () => {
    const error = await app
      .withTenant(t.id, (tx) =>
        tx.insert(clients).values({
          tenantId: t.id,
          email: `ONE@${t.slug.toUpperCase()}.EXAMPLE.COM`,
          firstName: "Uno",
          lastName: "Client",
        }),
      )
      .then(
        () => null,
        (e: unknown) => e,
      );
    // A unique violation (23505), not some other refusal.
    let code: unknown;
    for (
      let e = error as { code?: unknown; cause?: unknown } | undefined;
      e && !code;
      e = e.cause as typeof e
    ) {
      code = e.code;
    }
    expect(code).toBe("23505");
  });
});
