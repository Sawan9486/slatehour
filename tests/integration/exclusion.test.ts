// bookings_no_overlap (PRD F7): active bookings for one staff member can't overlap, buffers
// included; touching edges are fine; canceled, expired and finished bookings don't hold time.
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Database } from "@/lib/db/client";
import { createBooking } from "@/lib/booking/create";
import { unusableTokenHash } from "@/lib/booking/tokens";
import {
  adminDb,
  appDb,
  codeOf,
  createMiniTenant,
  insertBooking,
  openAllHours,
  plainService,
  type MiniTenant,
} from "./helpers";

let admin: Database;
let app: Database;
let t: MiniTenant;

beforeAll(async () => {
  admin = adminDb();
  app = appDb(12);
  t = await createMiniTenant(admin, "excl-studio");
  await openAllHours(admin, t);
});
afterAll(async () => {
  await app.end();
  await admin.end();
});

let dayCounter = 1;
/** A fresh day in August for each test, 09:00 UTC. */
const freshDay = () => new Date(Date.UTC(2026, 7, dayCounter++, 9, 0));
const at = (base: Date, minutes: number) => new Date(base.getTime() + minutes * 60_000);

// plainService: 45 minutes, 15 after. A booking at 09:00 blocks 09:00–10:00.
const book = (
  start: Date,
  opts: { staff?: 0 | 1; status?: "confirmed" | "canceled" | "expired" | "completed" } = {},
) =>
  codeOf(
    app.withTenant(t.id, (tx) =>
      insertBooking(tx, {
        tenantId: t.id,
        staffId: t.staffIds[opts.staff ?? 0],
        serviceId: t.serviceIds.plain,
        clientId: t.clientIds[0],
        start,
        status: opts.status,
      }),
    ),
  );

const OVERLAP = "23P01";

describe("bookings_no_overlap", () => {
  it("refuses an overlapping active booking for the same staff member", async () => {
    const d = freshDay();
    expect(await book(d)).toBeUndefined();
    expect(await book(at(d, 30))).toBe(OVERLAP);
    expect(await book(at(d, -30))).toBe(OVERLAP);
  });

  it("counts the buffer: a start inside the 15 minutes after is refused", async () => {
    const d = freshDay();
    expect(await book(d)).toBeUndefined(); // appointment 09:00–09:45, block to 10:00
    expect(await book(at(d, 50))).toBe(OVERLAP);
  });

  it("counts the buffer before: a block that starts earlier reaches back", async () => {
    const d = freshDay();
    const withBefore = { ...plainService, bufferBeforeMin: 10 };
    expect(await book(d)).toBeUndefined(); // block 09:00–10:00
    const code = await codeOf(
      app.withTenant(t.id, (tx) =>
        insertBooking(tx, {
          tenantId: t.id,
          staffId: t.staffIds[0],
          serviceId: t.serviceIds.plain,
          clientId: t.clientIds[0],
          start: at(d, 65), // block starts 10:05 - 10 = 09:55
          service: withBefore,
        }),
      ),
    );
    expect(code).toBe(OVERLAP);
  });

  it("allows blocks that touch: one ends at 10:00, the next starts at 10:00", async () => {
    const d = freshDay();
    expect(await book(d)).toBeUndefined();
    expect(await book(at(d, 60))).toBeUndefined();
    expect(await book(at(d, -60))).toBeUndefined();
  });

  it("allows the same time for a different staff member", async () => {
    const d = freshDay();
    expect(await book(d, { staff: 0 })).toBeUndefined();
    expect(await book(d, { staff: 1 })).toBeUndefined();
  });

  it.each(["canceled", "expired", "completed"] as const)(
    "a %s booking doesn't block the time",
    async (status) => {
      const d = freshDay();
      expect(await book(d, { status })).toBeUndefined();
      expect(await book(d)).toBeUndefined();
      // …and doesn't get blocked by an active one either.
      expect(await book(d, { status })).toBeUndefined();
    },
  );

  it("a pending hold blocks like a confirmed booking", async () => {
    const d = freshDay();
    const now = at(d, -24 * 60);
    const first = await app.withTenant(t.id, (tx) =>
      createBooking(tx, {
        tenantId: t.id,
        serviceId: t.serviceIds.deposit,
        staffId: t.staffIds[1],
        clientId: t.clientIds[0],
        start: d,
        now,
        source: "public",
        manageTokenHash: unusableTokenHash(),
        actor: "client",
      }),
    );
    expect(first).toMatchObject({ ok: true, status: "pending_payment" });
    expect(await book(d, { staff: 1 })).toBe(OVERLAP);
  });

  it("an expired hold is cleared by createBooking and frees the time", async () => {
    const d = freshDay();
    const create = (now: Date) =>
      app.withTenant(t.id, (tx) =>
        createBooking(tx, {
          tenantId: t.id,
          serviceId: t.serviceIds.deposit,
          staffId: t.staffIds[1],
          clientId: t.clientIds[1],
          start: d,
          now,
          source: "public",
          manageTokenHash: unusableTokenHash(),
          actor: "client",
        }),
      );
    expect(await create(at(d, -120))).toMatchObject({ ok: true });
    expect(await create(at(d, -100))).toMatchObject({ ok: false, code: "SLOT_TAKEN" });
    // 31 minutes after the first hold: it has run out, so the slot is free again.
    expect(await create(at(d, -89))).toMatchObject({ ok: true, status: "pending_payment" });
    // The run-out hold is now expired, without a hold time (only a pending booking has one).
    const { rows } = await admin.withTenant(t.id, (tx) =>
      tx.execute<{ status: string; hold: Date | null }>(
        sql`select status, hold_expires_at as hold from bookings where start_at = ${d.toISOString()}::timestamptz and status = 'expired'`,
      ),
    );
    expect(rows).toEqual([{ status: "expired", hold: null }]);
  });

  it("10 parallel attempts at the same slot: exactly 1 wins, 9 get SLOT_TAKEN", async () => {
    const d = freshDay();
    const attempts = Array.from({ length: 10 }, () =>
      app.withTenant(t.id, (tx) =>
        createBooking(tx, {
          tenantId: t.id,
          serviceId: t.serviceIds.plain,
          staffId: t.staffIds[0],
          clientId: t.clientIds[0],
          start: d,
          now: at(d, -24 * 60),
          source: "public",
          manageTokenHash: unusableTokenHash(),
          actor: "client",
        }),
      ),
    );
    const results = await Promise.all(attempts);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.code === "SLOT_TAKEN")).toHaveLength(9);
    const { rows } = await admin.withTenant(t.id, (tx) =>
      tx.execute<{ n: number }>(
        sql`select count(*)::int as n from bookings where start_at = ${d.toISOString()}::timestamptz and staff_id = ${t.staffIds[0]}`,
      ),
    );
    expect(rows[0]!.n).toBe(1);
  });

  it("a refused booking leaves the surrounding transaction usable", async () => {
    const d = freshDay();
    expect(await book(d)).toBeUndefined();
    const outcome = await app.withTenant(t.id, async (tx) => {
      const r = await createBooking(tx, {
        tenantId: t.id,
        serviceId: t.serviceIds.plain,
        staffId: t.staffIds[0],
        clientId: t.clientIds[0],
        start: d,
        now: at(d, -60 * 24),
        source: "dashboard",
        manageTokenHash: unusableTokenHash(),
        actor: "owner",
      });
      const after = await createBooking(tx, {
        tenantId: t.id,
        serviceId: t.serviceIds.plain,
        staffId: t.staffIds[0],
        clientId: t.clientIds[0],
        start: at(d, 120),
        now: at(d, -60 * 24),
        source: "dashboard",
        manageTokenHash: unusableTokenHash(),
        actor: "owner",
      });
      return [r, after];
    });
    expect(outcome[0]).toMatchObject({ ok: false, code: "SLOT_TAKEN" });
    expect(outcome[1]).toMatchObject({ ok: true, status: "confirmed" });
  });

  it("createBooking refuses staff who don't do the service and unknown services", async () => {
    const outsider = randomUUID();
    const r = await app.withTenant(t.id, (tx) =>
      createBooking(tx, {
        tenantId: t.id,
        serviceId: outsider,
        staffId: t.staffIds[0],
        clientId: t.clientIds[0],
        start: freshDay(),
        now: new Date("2026-05-01T00:00:00Z"),
        source: "public",
        manageTokenHash: unusableTokenHash(),
        actor: "client",
      }),
    );
    expect(r).toEqual({ ok: false, code: "NOT_FOUND" });
  });

  it("createBooking refuses an archived staff member, and one from another tenant", async () => {
    const other = await createMiniTenant(admin, "excl-other");
    const attempt = (staffId: string) =>
      app.withTenant(t.id, (tx) =>
        createBooking(tx, {
          tenantId: t.id,
          serviceId: t.serviceIds.plain,
          staffId,
          clientId: t.clientIds[0],
          start: freshDay(),
          now: new Date("2026-05-01T00:00:00Z"),
          source: "public",
          manageTokenHash: unusableTokenHash(),
          actor: "client",
        }),
      );
    const archived = t.staffIds[1];
    await admin.withTenant(t.id, (tx) =>
      tx.execute(sql`update staff set active = false where id = ${archived}`),
    );
    try {
      expect(await attempt(archived)).toEqual({ ok: false, code: "STAFF_INACTIVE" });
      expect(await attempt(other.staffIds[0])).toEqual({ ok: false, code: "NOT_FOUND" });
      expect(await attempt(randomUUID())).toEqual({ ok: false, code: "NOT_FOUND" });
    } finally {
      await admin.withTenant(t.id, (tx) =>
        tx.execute(sql`update staff set active = true where id = ${archived}`),
      );
    }
  });
});
