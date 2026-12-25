// The public booking path as the app role: everything about the booking comes from the
// database, an existing client's record is never rewritten, a refused attempt leaves nothing
// behind, the manage token is stored only as its peppered hash, and another tenant's service
// can't be booked under this tenant.
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { hashManageToken } from "@/lib/booking/tokens";
import type { Database } from "@/lib/db/client";
import { bookingEvents, bookings, clients, tenants } from "@/lib/db/schema";
import { bookPublic } from "@/lib/public/book";
import type { Details } from "@/lib/public/booking-form";
import { adminDb, appDb, createMiniTenant, openAllHours, type MiniTenant } from "./helpers";

const PEPPER = "test-pepper-0123456789abcdef0123456789abcdef";
let admin: Database;
let app: Database;
let t: MiniTenant;
let other: MiniTenant;

beforeAll(async () => {
  admin = adminDb();
  app = appDb();
  const suffix = randomUUID().slice(0, 8);
  t = await createMiniTenant(admin, `pub-${suffix}`);
  other = await createMiniTenant(admin, `pub-other-${suffix}`);
  await openAllHours(admin, t);
  await openAllHours(admin, other);
});
afterAll(async () => {
  for (const id of [t.id, other.id]) {
    await admin.withTenant(id, (tx) => tx.delete(tenants).where(eq(tenants.id, id)));
  }
  await app.end();
  await admin.end();
});

let day = 1;
const freshStart = () => new Date(Date.UTC(2026, 9, day++, 16, 0));
const details = (email: string): Details => ({
  firstName: "Lena",
  lastName: "Ortiz",
  email,
  phone: "+15125550142",
  note: "Window seat <b>please</b>",
});
const book = (
  start: Date,
  email: string,
  opts: { serviceId?: string; staffId?: string; tenant?: MiniTenant } = {},
) => {
  const tenant = opts.tenant ?? t;
  return app.withTenant(tenant.id, (tx) =>
    bookPublic(tx, {
      tenantId: tenant.id,
      slot: {
        serviceId: opts.serviceId ?? tenant.serviceIds.deposit,
        staffId: opts.staffId ?? "any",
        start,
        tz: "America/Los_Angeles",
      },
      details: details(email),
      now: new Date(start.getTime() - 3 * 86_400_000),
      pepper: PEPPER,
    }),
  );
};

it("books from the service row, confirmed with the deposit owed, the token only hashed", async () => {
  const start = freshStart();
  const r = await book(start, `new-${randomUUID().slice(0, 6)}@example.com`);
  if (!r.ok) throw new Error(`expected a booking, got ${r.code}`);
  expect(r.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  const [row] = await admin.withTenant(t.id, (tx) =>
    tx.select().from(bookings).where(eq(bookings.id, r.bookingId)),
  );
  expect(row).toMatchObject({
    tenantId: t.id,
    status: "confirmed",
    priceCents: 10000,
    depositCents: 2000,
    depositStatus: "pending",
    holdExpiresAt: null,
    endAt: new Date(start.getTime() + 60 * 60_000),
    source: "public",
    clientTimezone: "America/Los_Angeles",
    clientNote: "Window seat <b>please</b>",
  });
  expect(t.staffIds).toContain(row!.staffId);
  expect(row!.manageTokenHash.equals(hashManageToken(r.token, PEPPER))).toBe(true);
  // The raw token is nowhere in the booking or its events.
  const { rows } = await admin.withTenant(t.id, (tx) =>
    tx.execute<{ hits: number }>(
      sql`select count(*)::int as hits from bookings b left join booking_events e on e.booking_id = b.id
          where b.id = ${r.bookingId} and (b::text like ${"%" + r.token + "%"} or e::text like ${"%" + r.token + "%"})`,
    ),
  );
  expect(rows[0]!.hits).toBe(0);
  const events = await admin.withTenant(t.id, (tx) =>
    tx.select().from(bookingEvents).where(eq(bookingEvents.bookingId, r.bookingId)),
  );
  expect(events.map((e) => e.data)).toEqual([{ status: "confirmed", deposit: "not_taken" }]);
});

it("uses an existing client by email (any case) without rewriting their name or phone", async () => {
  const email = `one@pub-${t.id}.example.com`;
  await admin.withTenant(t.id, (tx) =>
    tx.update(clients).set({ email, phone: null }).where(eq(clients.id, t.clientIds[0])),
  );
  const r = await book(freshStart(), email.toUpperCase().toLowerCase());
  if (!r.ok) throw new Error("expected a booking");
  const [row] = await admin.withTenant(t.id, (tx) =>
    tx
      .select({ clientId: bookings.clientId, first: clients.firstName, phone: clients.phone })
      .from(bookings)
      .innerJoin(clients, eq(clients.id, bookings.clientId))
      .where(eq(bookings.id, r.bookingId)),
  );
  expect(row).toEqual({ clientId: t.clientIds[0], first: "One", phone: null });
});

it("a refused attempt returns alternatives and leaves no new client behind", async () => {
  const start = freshStart();
  const staffId = t.staffIds[0];
  expect(
    await book(start, `first-${randomUUID().slice(0, 6)}@example.com`, { staffId }),
  ).toMatchObject({ ok: true });
  const email = `late-${randomUUID().slice(0, 6)}@example.com`;
  const r = await book(start, email, { staffId });
  expect(r).toMatchObject({ ok: false, code: "SLOT_TAKEN" });
  expect(r.ok === false && r.code === "SLOT_TAKEN" && r.alternatives.length).toBe(3);
  const found = await admin.withTenant(t.id, (tx) =>
    tx.select().from(clients).where(eq(clients.email, email)),
  );
  expect(found).toEqual([]);
});

it("anyone available: a taken person's time goes to the other person, then neither", async () => {
  const start = freshStart();
  const a = await book(start, `a-${randomUUID().slice(0, 6)}@example.com`);
  const b = await book(start, `b-${randomUUID().slice(0, 6)}@example.com`);
  const c = await book(start, `c-${randomUUID().slice(0, 6)}@example.com`);
  expect([a.ok, b.ok, c.ok]).toEqual([true, true, false]);
  const staffIds = await admin.withTenant(t.id, (tx) =>
    tx.select({ staffId: bookings.staffId }).from(bookings).where(eq(bookings.startAt, start)),
  );
  expect(new Set(staffIds.map((s) => s.staffId))).toEqual(new Set(t.staffIds));
});

it("another tenant's service or staff member can't be booked under this tenant", async () => {
  const start = freshStart();
  expect(await book(start, "x@example.com", { serviceId: other.serviceIds.plain })).toMatchObject({
    ok: false,
  });
  // Neither left a client behind.
  const strays = await admin.withTenant(t.id, (tx) =>
    tx.select().from(clients).where(eq(clients.lastName, "Ortiz")),
  );
  expect(strays.map((c) => c.email)).not.toContain("x@example.com");
  expect(
    await book(start, "y@example.com", {
      serviceId: t.serviceIds.plain,
      staffId: other.staffIds[0],
    }),
  ).toEqual({ ok: false, code: "NOT_FOUND" });
  const none = await admin.withTenant(other.id, (tx) =>
    tx.select().from(bookings).where(eq(bookings.startAt, start)),
  );
  expect(none).toEqual([]);
});
