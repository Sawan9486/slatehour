// Against real Postgres as the app role: a booking made from the dashboard (same
// createBooking path as the public flow), completed and no-show, staff limited to their own
// bookings, and the calendar's day read staying inside its tenant.
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Database } from "@/lib/db/client";
import { bookingEvents, bookings, clients, tenants } from "@/lib/db/schema";
import { cancelByBusiness } from "@/lib/booking/cancel";
import { planBooking } from "@/lib/booking/create";
import { markOutcome } from "@/lib/booking/outcome";
import { unusableTokenHash } from "@/lib/booking/tokens";
import { bookFromDashboard } from "@/lib/dashboard/book";
import { buildDay, loadDay } from "@/lib/dashboard/day";
import {
  adminDb,
  appDb,
  createMiniTenant,
  insertBooking,
  openAllHours,
  plainService,
  type MiniTenant,
} from "./helpers";

const PEPPER = "test-pepper-dashboard-0123456789abcdef0123456789";
const NOW = new Date("2026-11-10T15:00:00Z");
const HOUR = 3_600_000;

let admin: Database;
let app: Database;
let t: MiniTenant;
let other: MiniTenant;

beforeAll(async () => {
  admin = adminDb();
  app = appDb(4);
  t = await createMiniTenant(admin, `dash-${randomUUID().slice(0, 8)}`);
  other = await createMiniTenant(admin, `dash-o-${randomUUID().slice(0, 8)}`);
  await openAllHours(admin, t);
});
afterAll(async () => {
  for (const x of [t, other]) {
    await admin.withTenant(x.id, (tx) => tx.delete(tenants).where(eq(tenants.id, x.id)));
  }
  await app.end();
  await admin.end();
});

const details = (email: string) => ({
  firstName: "Ava",
  lastName: "Chen",
  email,
  phone: null,
  note: null,
});

describe("bookFromDashboard", () => {
  it("books through createBooking, from the dashboard; a deposit service is confirmed, deposit not taken", async () => {
    const start = new Date("2026-11-20T16:00:00Z");
    const r = await app.withTenant(t.id, (tx) =>
      bookFromDashboard(tx, {
        tenantId: t.id,
        serviceId: t.serviceIds.deposit,
        staffId: t.staffIds[0],
        start,
        details: details("ava.dash@example.com"),
        now: NOW,
        pepper: PEPPER,
        actor: "owner",
      }),
    );
    expect(r).toMatchObject({ ok: true, status: "confirmed" });
    const [row] = await app.withTenant(t.id, (tx) =>
      tx
        .select()
        .from(bookings)
        .where(eq(bookings.id, (r as { bookingId: string }).bookingId)),
    );
    expect(row).toMatchObject({
      source: "dashboard",
      status: "confirmed",
      depositStatus: "pending",
    });
    const [event] = await app.withTenant(t.id, (tx) =>
      tx.select().from(bookingEvents).where(eq(bookingEvents.bookingId, row!.id)),
    );
    expect(event).toMatchObject({ type: "created", actor: "owner" });
  });

  it("a taken time comes back with alternatives and leaves no new client behind", async () => {
    const start = new Date("2026-11-21T16:00:00Z");
    await app.withTenant(t.id, (tx) =>
      insertBooking(tx, {
        tenantId: t.id,
        staffId: t.staffIds[1],
        serviceId: t.serviceIds.plain,
        clientId: t.clientIds[0],
        start,
      }),
    );
    const r = await app.withTenant(t.id, (tx) =>
      bookFromDashboard(tx, {
        tenantId: t.id,
        serviceId: t.serviceIds.plain,
        staffId: t.staffIds[1],
        start,
        details: details("new.person.dash@example.com"),
        now: NOW,
        pepper: PEPPER,
        actor: "owner",
      }),
    );
    expect(r.ok).toBe(false);
    expect(r).toMatchObject({ code: "SLOT_TAKEN" });
    expect((r as { alternatives: unknown[] }).alternatives.length).toBeGreaterThan(0);
    const found = await app.withTenant(t.id, (tx) =>
      tx.select().from(clients).where(eq(clients.email, "new.person.dash@example.com")),
    );
    expect(found).toEqual([]);
  });
});

/** A confirmed booking with a paid deposit, as the webhook leaves one. */
async function paidBooking(start: Date): Promise<string> {
  const id = randomUUID();
  const plan = planBooking({
    id,
    tenantId: t.id,
    service: { id: t.serviceIds.deposit, active: true, ...plainService, depositCents: 2000 },
    staffId: t.staffIds[0],
    staffServiceIds: new Set([t.serviceIds.deposit]),
    clientId: t.clientIds[1],
    start,
    status: { kind: "fixed", status: "confirmed", depositStatus: "paid" },
    now: new Date("2026-11-01T12:00:00Z"),
    source: "public",
    manageTokenHash: unusableTokenHash(),
  });
  if (!plan.ok) throw new Error(plan.code);
  await app.withTenant(t.id, (tx) => tx.insert(bookings).values(plan.row));
  return id;
}

describe("markOutcome and the staff limit", () => {
  it("no-show after the start keeps the paid deposit; the second mark is refused", async () => {
    const start = new Date(NOW.getTime() - 2 * HOUR);
    const id = await paidBooking(start);
    const r = await app.withTenant(t.id, (tx) =>
      markOutcome(tx, { bookingId: id, outcome: "no_show", actor: "owner", now: NOW }),
    );
    expect(r).toEqual({ ok: true, bookingId: id, depositStatus: "forfeited" });
    const again = await app.withTenant(t.id, (tx) =>
      markOutcome(tx, { bookingId: id, outcome: "completed", actor: "owner", now: NOW }),
    );
    expect(again).toEqual({ ok: false, code: "NOT_ACTIVE" });
  });

  it("staff can't mark or cancel another person's booking; their own works", async () => {
    const id = await paidBooking(new Date(NOW.getTime() - 5 * HOUR));
    const asBo = { onlyStaffId: t.staffIds[1] };
    expect(
      await app.withTenant(t.id, (tx) =>
        markOutcome(tx, { bookingId: id, outcome: "completed", actor: "staff", now: NOW, ...asBo }),
      ),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(
      await app.withTenant(t.id, (tx) =>
        cancelByBusiness(tx, { bookingId: id, actor: "staff", now: NOW, ...asBo }),
      ),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
    const [row] = await app.withTenant(t.id, (tx) =>
      tx.select().from(bookings).where(eq(bookings.id, id)),
    );
    expect(row!.status).toBe("confirmed");
    expect(
      await app.withTenant(t.id, (tx) =>
        markOutcome(tx, {
          bookingId: id,
          outcome: "completed",
          actor: "staff",
          now: NOW,
          onlyStaffId: t.staffIds[0],
        }),
      ),
    ).toMatchObject({ ok: true });
  });

  it("another business's booking isn't found at all", async () => {
    const r = await app.withTenant(t.id, (tx) =>
      markOutcome(tx, {
        bookingId: other.bookingId,
        outcome: "completed",
        actor: "owner",
        now: NOW,
      }),
    );
    expect(r).toEqual({ ok: false, code: "NOT_FOUND" });
  });
});

describe("loadDay", () => {
  it("reads one day inside the tenant: active bookings only, one person when asked", async () => {
    const date = "2026-11-25";
    const start = new Date("2026-11-25T17:00:00Z"); // 11:00 in Chicago
    const kept = await app.withTenant(t.id, (tx) =>
      insertBooking(tx, {
        tenantId: t.id,
        staffId: t.staffIds[0],
        serviceId: t.serviceIds.plain,
        clientId: t.clientIds[0],
        start,
      }),
    );
    await app.withTenant(t.id, (tx) =>
      insertBooking(tx, {
        tenantId: t.id,
        staffId: t.staffIds[1],
        serviceId: t.serviceIds.plain,
        clientId: t.clientIds[0],
        start,
        status: "canceled",
      }),
    );
    const [tenant] = await admin.withTenant(t.id, (tx) =>
      tx.select({ zone: tenants.timezone }).from(tenants).where(eq(tenants.id, t.id)),
    );
    const zone = tenant!.zone;
    const day = await app.withTenant(t.id, async (tx) =>
      buildDay(await loadDay(tx, { date, zone, now: NOW })),
    );
    expect(day.columns.map((c) => c.bookings.map((b) => b.id))).toEqual([[kept], []]);
    expect(day.columns[0]!.bookings[0]).toMatchObject({
      serviceName: "Plain",
      status: "confirmed",
    });
    const one = await app.withTenant(t.id, async (tx) =>
      buildDay(await loadDay(tx, { date, zone, now: NOW, staffId: t.staffIds[1] })),
    );
    expect(one.columns.map((c) => c.id)).toEqual([t.staffIds[1]]);
    // The other tenant's day, read in this tenant's transaction, is empty: row security.
    const foreign = await app.withTenant(other.id, async (tx) =>
      buildDay(await loadDay(tx, { date, zone, now: NOW })),
    );
    expect(foreign.columns.flatMap((c) => c.bookings)).toEqual([]);
    expect(foreign.columns.map((c) => c.id)).toEqual(other.staffIds);
  });
});
