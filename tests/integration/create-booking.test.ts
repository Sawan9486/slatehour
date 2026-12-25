// createBooking's fresh reads (PRD F7.2, F6.5) and the booking rate limit, against Postgres as
// the app role: the recheck refuses what the engine refuses even when no booking overlaps, the
// alternatives come from the database as it is after the refusal, and 10 an hour per address is
// exact under parallel requests.
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { createBooking, type CreateInput } from "@/lib/booking/create";
import { unusableTokenHash } from "@/lib/booking/tokens";
import type { Database } from "@/lib/db/client";
import { breaks, rateLimits, tenants, timeOff } from "@/lib/db/schema";
import { BOOKING_LIMIT, hitLimit, ipKey } from "@/lib/rate-limit";
import {
  adminDb,
  appDb,
  createMiniTenant,
  insertBooking,
  openAllHours,
  type MiniTenant,
} from "./helpers";

let admin: Database;
let app: Database;
let t: MiniTenant;

beforeAll(async () => {
  admin = adminDb();
  app = appDb(16);
  t = await createMiniTenant(admin, `create-${randomUUID().slice(0, 8)}`);
  await openAllHours(admin, t);
});
afterAll(async () => {
  await admin.withTenant(t.id, (tx) => tx.delete(tenants).where(eq(tenants.id, t.id)));
  await app.end();
  await admin.end();
});

let dayCounter = 1;
/** A fresh September day for each test, 15:00 UTC (10:00 in Chicago). */
const freshDay = () => new Date(Date.UTC(2026, 8, dayCounter++, 15, 0));
const at = (base: Date, minutes: number) => new Date(base.getTime() + minutes * 60_000);
const iso = (d: Date) => d.toISOString();

const attempt = (start: Date, extra: Partial<CreateInput> = {}) =>
  app.withTenant(t.id, (tx) =>
    createBooking(tx, {
      tenantId: t.id,
      serviceId: t.serviceIds.plain,
      staffId: t.staffIds[0],
      clientId: t.clientIds[0],
      start,
      now: at(start, -3 * 24 * 60),
      source: "public",
      manageTokenHash: unusableTokenHash(),
      actor: "client",
      ...extra,
    }),
  );

const countAt = async (start: Date) => {
  const { rows } = await admin.withTenant(t.id, (tx) =>
    tx.execute<{ n: number }>(
      sql`select count(*)::int as n from bookings where tenant_id = ${t.id} and start_at = ${iso(start)}::timestamptz`,
    ),
  );
  return rows[0]!.n;
};

describe("the recheck inside the transaction", () => {
  it("refuses a time inside time off, with nothing written", async () => {
    const d = freshDay();
    await admin.withTenant(t.id, (tx) =>
      tx.insert(timeOff).values({
        tenantId: t.id,
        staffId: t.staffIds[0],
        startsAt: at(d, -30),
        endsAt: at(d, 60),
      }),
    );
    const r = await attempt(d);
    expect(r).toMatchObject({ ok: false, code: "SLOT_TAKEN" });
    expect(await countAt(d)).toBe(0);
    // The other person is free then: the same time with them goes through.
    expect(await attempt(d, { staffId: t.staffIds[1] })).toMatchObject({ ok: true });
  });

  it("refuses a time inside a weekly break, and one closer than the notice period", async () => {
    const d = freshDay();
    const weekday = ((d.getUTCDay() + 6) % 7) + 1;
    const [b] = await admin.withTenant(t.id, (tx) =>
      tx
        .insert(breaks)
        .values({
          tenantId: t.id,
          staffId: t.staffIds[0],
          weekday,
          startLocal: "10:00",
          endLocal: "10:30",
        })
        .returning({ id: breaks.id }),
    );
    try {
      expect(await attempt(d)).toMatchObject({ ok: false, code: "SLOT_TAKEN" });
    } finally {
      await admin.withTenant(t.id, (tx) => tx.delete(breaks).where(eq(breaks.id, b!.id)));
    }
    await admin.withTenant(t.id, (tx) =>
      tx.update(tenants).set({ minNoticeMinutes: 120 }).where(eq(tenants.id, t.id)),
    );
    try {
      expect(await attempt(d, { now: at(d, -90) })).toMatchObject({ code: "SLOT_TAKEN" });
      expect(await attempt(d, { now: at(d, -150) })).toMatchObject({ ok: true });
    } finally {
      await admin.withTenant(t.id, (tx) =>
        tx.update(tenants).set({ minNoticeMinutes: 0 }).where(eq(tenants.id, t.id)),
      );
    }
  });
});

describe("SLOT_TAKEN alternatives", () => {
  it("are the 3 nearest open times, read after the refusal, never the taken one", async () => {
    const d = freshDay();
    // 45 minutes plus 15 after: a booking at 10:00 blocks 10:00 to 11:00.
    expect(await attempt(d)).toMatchObject({ ok: true });
    // Someone else takes 11:00 a moment later; the alternatives must already know.
    await admin.withTenant(t.id, (tx) =>
      insertBooking(tx, {
        tenantId: t.id,
        staffId: t.staffIds[0],
        serviceId: t.serviceIds.plain,
        clientId: t.clientIds[1],
        start: at(d, 60),
      }),
    );
    const r = await attempt(d);
    expect(r.ok).toBe(false);
    if (r.ok || r.code !== "SLOT_TAKEN") throw new Error("expected SLOT_TAKEN");
    // Free: 9:00 (ends 10:00, touching) and earlier; 12:00 and later. Without the 11:00
    // booking, 11:00 would be among the nearest; it isn't, so the read came after it.
    expect(r.alternatives.map((a) => a.start)).toEqual([
      iso(at(d, -90)),
      iso(at(d, -75)),
      iso(at(d, -60)),
    ]);
    expect(new Set(r.alternatives.map((a) => a.staffId))).toEqual(new Set([t.staffIds[0]]));
  });

  it("follow the client's staff choice: with anyone, the other person's same time is offered", async () => {
    const d = freshDay();
    expect(await attempt(d)).toMatchObject({ ok: true });
    const r = await attempt(d, { staffChoice: "any" });
    if (r.ok || r.code !== "SLOT_TAKEN") throw new Error("expected SLOT_TAKEN");
    // The asked time itself is never offered; the nearest are 15 minutes either side.
    expect(r.alternatives.map((a) => a.start)).toEqual(
      [iso(at(d, -15)), iso(at(d, 15)), iso(at(d, -30))].sort(),
    );
  });
});

describe("booking rate limit", () => {
  const hit = (key: string, now: Date) =>
    app.withTenant(t.id, (tx) => hitLimit(tx, BOOKING_LIMIT, key, now));

  it("allows exactly 10 an hour per address, even 15 at once", async () => {
    const key = ipKey(BOOKING_LIMIT, `198.51.100.${Math.floor(Math.random() * 200)}`);
    const now = new Date("2026-09-01T10:05:00Z");
    const results = await Promise.all(Array.from({ length: 15 }, () => hit(key, now)));
    expect(results.filter(Boolean)).toHaveLength(10);
    expect(await hit(key, new Date("2026-09-01T10:59:59Z"))).toBe(false);
    // Another address has its own count; the next hour starts again and drops the old row.
    expect(await hit(ipKey(BOOKING_LIMIT, "192.0.2.1"), now)).toBe(true);
    expect(await hit(key, new Date("2026-09-01T11:00:00Z"))).toBe(true);
    const rows = await admin.withTenant(t.id, (tx) =>
      tx.select().from(rateLimits).where(eq(rateLimits.key, key)),
    );
    expect(rows).toEqual([{ key, windowStart: new Date("2026-09-01T11:00:00Z"), count: 1 }]);
  });
});
