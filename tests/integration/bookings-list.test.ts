// Against real Postgres as the app role: the bookings table's filters, search and
// server pagination, staff limited to their own bookings, and a booking's record with its history
// (events and emails in one order) staying inside its tenant.
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Database } from "@/lib/db/client";
import { bookingEvents, emailLog, tenants } from "@/lib/db/schema";
import {
  bookingRecord,
  bookingsPage,
  parseBookingFilter,
  type BookingFilter,
} from "@/lib/dashboard/bookings";
import { adminDb, appDb, createMiniTenant, insertBooking, type MiniTenant } from "./helpers";

let admin: Database;
let app: Database;
let t: MiniTenant;
let other: MiniTenant;
const ZONE = "America/Chicago";
const ids: { late: string; canceled: string; two: string[] } = { late: "", canceled: "", two: [] };

const filter = (f: Partial<BookingFilter> = {}): BookingFilter => ({
  ...parseBookingFilter({}, "2026-12-01"),
  ...f,
});
const page = (f: Partial<BookingFilter>, onlyStaffId: string | null = null) =>
  app.withTenant(t.id, (tx) => bookingsPage(tx, { filter: filter(f), zone: ZONE, onlyStaffId }));

beforeAll(async () => {
  admin = adminDb();
  app = appDb(4);
  // The mini tenant's own booking is on 2 June 2026, before the list's default start.
  t = await createMiniTenant(admin, `list-${randomUUID().slice(0, 8)}`);
  other = await createMiniTenant(admin, `list-o-${randomUUID().slice(0, 8)}`);
  await admin.withTenant(t.id, async (tx) => {
    // 30 for "One Client" with the first person: ten days from 1 December, three a day.
    for (let d = 0; d < 10; d++) {
      for (let h = 0; h < 3; h++) {
        await insertBooking(tx, {
          tenantId: t.id,
          staffId: t.staffIds[0],
          serviceId: t.serviceIds.plain,
          clientId: t.clientIds[0],
          start: new Date(Date.UTC(2026, 11, 1 + d, 15 + h)),
        });
      }
    }
    // Three for "Two Client" with the second person, one of them canceled and one at 11:30 PM
    // on 1 December in Austin (5:30 UTC on the 2nd).
    ids.late = await insertBooking(tx, {
      tenantId: t.id,
      staffId: t.staffIds[1],
      serviceId: t.serviceIds.plain,
      clientId: t.clientIds[1],
      start: new Date("2026-12-02T05:30:00Z"),
    });
    ids.canceled = await insertBooking(tx, {
      tenantId: t.id,
      staffId: t.staffIds[1],
      serviceId: t.serviceIds.plain,
      clientId: t.clientIds[1],
      start: new Date("2026-12-03T16:00:00Z"),
      status: "canceled",
    });
    const third = await insertBooking(tx, {
      tenantId: t.id,
      staffId: t.staffIds[1],
      serviceId: t.serviceIds.plain,
      clientId: t.clientIds[1],
      start: new Date("2026-12-04T16:00:00Z"),
    });
    ids.two = [ids.late, ids.canceled, third];

    // The canceled booking's history: created, an email, canceled and its email in the same
    // instant (the event first), as the booking code writes them.
    const created = new Date("2026-11-20T10:00:00Z");
    const canceled = new Date("2026-11-25T09:00:00Z");
    await tx.insert(bookingEvents).values([
      {
        tenantId: t.id,
        bookingId: ids.canceled,
        type: "created",
        actor: "client",
        data: { status: "confirmed" },
        createdAt: created,
      },
      {
        tenantId: t.id,
        bookingId: ids.canceled,
        type: "canceled",
        actor: "owner",
        data: { inPolicy: true },
        createdAt: canceled,
      },
    ]);
    const email = (kind: string, at: Date) => ({
      tenantId: t.id,
      bookingId: ids.canceled,
      kind,
      fromName: "Test",
      toEmail: `two@${t.slug}.example.com`,
      toName: "Two Client",
      subject: kind,
      html: "<p>x</p>",
      textBody: "x",
      createdAt: at,
    });
    await tx.insert(emailLog).values([email("canceled", canceled), email("confirmed", created)]);
  });
});
afterAll(async () => {
  for (const x of [t, other]) {
    await admin.withTenant(x.id, (tx) => tx.delete(tenants).where(eq(tenants.id, x.id)));
  }
  await app.end();
  await admin.end();
});

describe("bookingsPage", () => {
  it("lists from today, oldest first, 25 a page, and clamps a page past the end", async () => {
    const first = await page({});
    expect(first.total).toBe(33);
    expect(first.pages).toBe(2);
    expect(first.rows).toHaveLength(25);
    const starts = first.rows.map((r) => r.startIso);
    expect([...starts].sort()).toEqual(starts);
    const last = await page({ page: 99 });
    expect(last.page).toBe(2);
    expect(last.rows).toHaveLength(8);
  });

  it("with no start, lists newest first and includes earlier bookings", async () => {
    const all = await page({ from: null, page: 2 });
    expect(all.total).toBe(34);
    expect(all.rows.at(-1)!.startIso).toBe("2026-06-02T15:00:00.000Z");
  });

  it("counts days in the tenant's zone: 11:30 PM on 1 December belongs to the 1st", async () => {
    const day = await page({ from: "2026-12-01", to: "2026-12-01" });
    expect(day.total).toBe(4);
    expect(day.rows.map((r) => r.id)).toContain(ids.late);
  });

  it("filters by status and staff, and searches names and emails", async () => {
    expect((await page({ status: "canceled" })).rows.map((r) => r.id)).toEqual([ids.canceled]);
    expect((await page({ staffId: t.staffIds[1] })).total).toBe(3);
    expect((await page({ q: "two cli" })).total).toBe(3);
    expect((await page({ q: `ONE@${t.slug}` })).total).toBe(30);
    // Typed wildcards mean themselves.
    expect((await page({ q: "%" })).total).toBe(0);
    expect((await page({ q: "_" })).total).toBe(0);
  });

  it("keeps staff to their own bookings whatever the filter asks", async () => {
    const own = await page({ staffId: t.staffIds[0] }, t.staffIds[1]);
    expect(own.total).toBe(3);
    expect(new Set(own.rows.map((r) => r.id))).toEqual(new Set(ids.two));
  });

  it("sees nothing of another business", async () => {
    const r = await app.withTenant(other.id, (tx) =>
      bookingsPage(tx, { filter: filter({ from: null }), zone: ZONE, onlyStaffId: null }),
    );
    expect(r.rows.map((x) => x.id)).toEqual([other.bookingId]);
  });
});

describe("bookingRecord", () => {
  it("merges events and emails in time order, the event before its own email", async () => {
    const r = await app.withTenant(t.id, (tx) =>
      bookingRecord(tx, { id: ids.canceled, onlyStaffId: null }),
    );
    expect(r).not.toBeNull();
    expect(r!.status).toBe("canceled");
    expect(
      r!.history.map((h) => (h.kind === "event" ? `event:${h.type}` : `email:${h.emailKind}`)),
    ).toEqual(["event:created", "email:confirmed", "event:canceled", "email:canceled"]);
  });

  it("is null for a colleague's booking (staff) and for another business's booking", async () => {
    const colleague = await app.withTenant(t.id, (tx) =>
      bookingRecord(tx, { id: ids.canceled, onlyStaffId: t.staffIds[0] }),
    );
    expect(colleague).toBeNull();
    const foreign = await app.withTenant(t.id, (tx) =>
      bookingRecord(tx, { id: other.bookingId, onlyStaffId: null }),
    );
    expect(foreign).toBeNull();
  });
});
