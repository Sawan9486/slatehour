// The manage link against Postgres, as the app role: lookups and changes by token hash only open
// the booking under its own tenant; wrong and run-out tokens find nothing; inside the
// cancellation window nothing changes; a reschedule may overlap the booking's own old time,
// not someone else's; each change raises ics_sequence and writes its email with the new ICS.
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { Database } from "@/lib/db/client";
import { bookingEvents, bookings, emailLog, tenants } from "@/lib/db/schema";
import { cancelByToken, rescheduleByToken } from "@/lib/booking/manage";
import { hashManageToken, newManageToken } from "@/lib/booking/tokens";
import { writeCanceledEmail, writeChangedEmail } from "@/lib/email/booking-emails";
import { summarizeIcs } from "@/lib/ics/parse";
import { bookPublic } from "@/lib/public/book";
import { bookingByTokenHash } from "@/lib/public/booking-view";
import { adminDb, appDb, createMiniTenant, openAllHours, type MiniTenant } from "./helpers";

const PEPPER = "test-pepper-manage-0123456789abcdef0123456789";
const NOW = new Date("2026-11-01T12:00:00Z");
const START = new Date("2026-11-04T16:00:00Z");
const ctx = { appUrl: "http://localhost:3200", config: { mode: "outbox" as const }, now: NOW };
let admin: Database;
let app: Database;
let t: MiniTenant;
let other: MiniTenant;

beforeAll(async () => {
  admin = adminDb();
  app = appDb();
  const suffix = randomUUID().slice(0, 8);
  t = await createMiniTenant(admin, `manage-${suffix}`);
  other = await createMiniTenant(admin, `manage-other-${suffix}`);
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

async function book(start = START, staffId: string = t.staffIds[0]) {
  return app.withTenant(t.id, async (tx) => {
    const r = await bookPublic(tx, {
      tenantId: t.id,
      slot: { serviceId: t.serviceIds.plain, staffId, start, tz: undefined },
      details: {
        firstName: "Lena",
        lastName: "Ortiz",
        email: `lena-${randomUUID().slice(0, 6)}@example.com`,
        phone: null,
        note: null,
      },
      now: NOW,
      pepper: PEPPER,
    });
    if (!r.ok) throw new Error(r.code);
    return { id: r.bookingId, token: r.token, hash: hashManageToken(r.token, PEPPER) };
  });
}

const row = (id: string) =>
  admin.withTenant(
    t.id,
    async (tx) => (await tx.select().from(bookings).where(eq(bookings.id, id)))[0]!,
  );

it("a wrong token, a run-out token and another tenant's path find nothing and change nothing", async () => {
  const b = await book(new Date("2026-11-05T16:00:00Z"));
  const wrong = hashManageToken(newManageToken(), PEPPER);
  const unpeppered = hashManageToken(b.token, `${PEPPER}x`);
  await app.withTenant(t.id, async (tx) => {
    expect(await bookingByTokenHash(tx, wrong, NOW)).toBeNull();
    expect(await bookingByTokenHash(tx, unpeppered, NOW)).toBeNull();
    expect((await bookingByTokenHash(tx, b.hash, NOW))?.id).toBe(b.id);
    const late = new Date(new Date("2026-11-05T16:45:00Z").getTime() + 30 * 86_400_000 + 1000);
    expect(await bookingByTokenHash(tx, b.hash, late)).toBeNull();
    expect(await cancelByToken(tx, { tokenHash: b.hash, now: late })).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
  });
  // The right token under another business's path.
  await app.withTenant(other.id, async (tx) => {
    expect(await bookingByTokenHash(tx, b.hash, NOW)).toBeNull();
    expect(await cancelByToken(tx, { tokenHash: b.hash, now: NOW })).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
    expect(
      await rescheduleByToken(tx, {
        tokenHash: b.hash,
        staffChoice: "any",
        start: new Date("2026-11-06T16:00:00Z"),
        now: NOW,
      }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
  });
  expect(await row(b.id)).toMatchObject({ status: "confirmed", icsSequence: 0 });
});

it("inside the cancellation window, neither reschedule nor cancel changes anything", async () => {
  const start = new Date("2026-11-07T16:00:00Z");
  const b = await book(start);
  const inside = new Date(start.getTime() - 23 * 3_600_000);
  await app.withTenant(t.id, async (tx) => {
    expect(await cancelByToken(tx, { tokenHash: b.hash, now: inside })).toEqual({
      ok: false,
      code: "NOT_ALLOWED",
      reason: "outside_window",
    });
    expect(
      await rescheduleByToken(tx, {
        tokenHash: b.hash,
        staffChoice: t.staffIds[0],
        start: new Date("2026-11-09T16:00:00Z"),
        now: inside,
      }),
    ).toMatchObject({ code: "NOT_ALLOWED" });
  });
  expect(await row(b.id)).toMatchObject({ status: "confirmed", startAt: start, icsSequence: 0 });
});

it("reschedule overlaps its own old time, raises ics_sequence and writes the changed email", async () => {
  const b = await book();
  const later = new Date(START.getTime() + 30 * 60_000); // overlaps the old 45-minute block
  const r = await app.withTenant(t.id, async (tx) => {
    const moved = await rescheduleByToken(tx, {
      tokenHash: b.hash,
      staffChoice: t.staffIds[0],
      start: later,
      now: NOW,
    });
    if (!moved.ok) return moved;
    await writeChangedEmail(tx, t.id, b.id, moved.previousStart, ctx);
    return moved;
  });
  expect(r).toEqual({ ok: true, bookingId: b.id, previousStart: START });
  const after = await row(b.id);
  expect(after).toMatchObject({
    startAt: later,
    endAt: new Date(later.getTime() + 45 * 60_000),
    blockEndAt: new Date(later.getTime() + 60 * 60_000),
    icsSequence: 1,
    manageTokenHash: b.hash,
  });
  const [email] = await app.withTenant(t.id, (tx) =>
    tx
      .select()
      .from(emailLog)
      .where(and(eq(emailLog.bookingId, b.id), eq(emailLog.kind, "changed"))),
  );
  const ics = summarizeIcs(email!.ics!);
  expect(ics).toMatchObject({ method: "REQUEST", sequence: 1, uid: `${b.id}@slatehour` });
  expect(ics.start).toEqual(later);
  const events = await app.withTenant(t.id, (tx) =>
    tx.select().from(bookingEvents).where(eq(bookingEvents.bookingId, b.id)),
  );
  expect(events.map((e) => e.type)).toContain("rescheduled");
});

it("reschedule onto someone else's time is SLOT_TAKEN with alternatives, and nothing moves", async () => {
  const mine = await book(new Date("2026-11-10T16:00:00Z"));
  const theirs = new Date("2026-11-10T18:00:00Z");
  await book(theirs);
  const r = await app.withTenant(t.id, (tx) =>
    rescheduleByToken(tx, {
      tokenHash: mine.hash,
      staffChoice: t.staffIds[0],
      start: theirs,
      now: NOW,
    }),
  );
  expect(r).toMatchObject({ ok: false, code: "SLOT_TAKEN" });
  if (r.ok || r.code !== "SLOT_TAKEN") throw new Error("expected SLOT_TAKEN");
  expect(r.alternatives.length).toBeGreaterThan(0);
  expect(r.alternatives.every((a) => a.start !== theirs.toISOString())).toBe(true);
  expect(await row(mine.id)).toMatchObject({
    startAt: new Date("2026-11-10T16:00:00Z"),
    icsSequence: 0,
  });
});

it("cancel frees the time, raises the sequence and writes METHOD:CANCEL; a second cancel is refused", async () => {
  const start = new Date("2026-11-12T16:00:00Z");
  const b = await book(start);
  await app.withTenant(t.id, async (tx) => {
    expect(await cancelByToken(tx, { tokenHash: b.hash, now: NOW })).toEqual({
      ok: true,
      bookingId: b.id,
      refundDue: false,
    });
    await writeCanceledEmail(tx, t.id, b.id, ctx);
  });
  expect(await row(b.id)).toMatchObject({
    status: "canceled",
    canceledBy: "client",
    icsSequence: 1,
  });
  const [email] = await app.withTenant(t.id, (tx) =>
    tx
      .select()
      .from(emailLog)
      .where(and(eq(emailLog.bookingId, b.id), eq(emailLog.kind, "canceled"))),
  );
  expect(summarizeIcs(email!.ics!)).toMatchObject({ method: "CANCEL", sequence: 1 });
  // The time is free again: someone else can book it.
  await expect(book(start)).resolves.toMatchObject({ id: expect.any(String) });
  await app.withTenant(t.id, async (tx) => {
    expect(await cancelByToken(tx, { tokenHash: b.hash, now: NOW })).toEqual({
      ok: false,
      code: "NOT_ALLOWED",
      reason: "canceled",
    });
  });
});
