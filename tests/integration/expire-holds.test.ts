// The expire-holds job. Runs as the app role, under row security, each tenant in
// its own transaction. That an expired hold is already free before the job runs is tested in
// availability.test.ts ("a live hold blocks; an expired one is free before the sweeper runs").
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import type { Database } from "@/lib/db/client";
import { tenantIds } from "@/lib/db/lookup";
import { bookingEvents, bookings } from "@/lib/db/schema";
import { planBooking } from "@/lib/booking/create";
import { unusableTokenHash } from "@/lib/booking/tokens";
import { expireHolds, ExpireHoldsError } from "@/lib/jobs/expire-holds";
import type { EveryTenant } from "@/lib/jobs/run-job";
import { adminDb, appDb, createMiniTenant, insertBooking, type MiniTenant } from "./helpers";

const NOW = new Date("2026-06-01T12:00:00Z");
const MIN = 60_000;

let admin: Database;
let app: Database;
let a: MiniTenant;
let b: MiniTenant;

beforeAll(async () => {
  admin = adminDb();
  app = appDb(6);
  a = await createMiniTenant(admin, "hold-sweep-a");
  b = await createMiniTenant(admin, "hold-sweep-b");
});
afterAll(async () => {
  await app.end();
  await admin.end();
});
afterEach(async () => {
  for (const t of [a, b]) {
    await admin.withTenant(t.id, async (tx) => {
      await tx.delete(bookingEvents).where(eq(bookingEvents.tenantId, t.id));
      await tx
        .delete(bookings)
        .where(
          and(
            eq(bookings.tenantId, t.id),
            inArray(bookings.status, ["pending_payment", "expired"]),
          ),
        );
    });
  }
});

/** The job's way in, as the app role, limited to this file's two tenants. */
function only(...ts: MiniTenant[]): EveryTenant {
  return { tenantIds: async () => ts.map((t) => t.id), withTenant: app.withTenant };
}

/** A deposit booking holding its time until `holdExpiresAt`, written as the owner. */
async function hold(t: MiniTenant, start: string, holdExpiresAt: Date, staff = 1): Promise<string> {
  const id = randomUUID();
  const plan = planBooking({
    id,
    tenantId: t.id,
    service: {
      id: t.serviceIds.deposit,
      active: true,
      durationMin: 60,
      priceCents: 10000,
      depositCents: 2000,
      bufferBeforeMin: 0,
      bufferAfterMin: 0,
    },
    staffId: t.staffIds[staff as 0 | 1],
    staffServiceIds: new Set([t.serviceIds.deposit]),
    clientId: t.clientIds[1],
    start: new Date(start),
    status: { kind: "hold", holdExpiresAt },
    now: new Date(holdExpiresAt.getTime() - 30 * MIN),
    source: "public",
    manageTokenHash: unusableTokenHash(),
  });
  if (!plan.ok) throw new Error(plan.code);
  await admin.withTenant(t.id, (tx) => tx.insert(bookings).values(plan.row));
  return id;
}

async function rowOf(t: MiniTenant, id: string) {
  const [row] = await admin.withTenant(t.id, (tx) =>
    tx
      .select({
        status: bookings.status,
        hold: bookings.holdExpiresAt,
        deposit: bookings.depositStatus,
      })
      .from(bookings)
      .where(eq(bookings.id, id)),
  );
  return row;
}

async function eventsOf(t: MiniTenant) {
  return admin.withTenant(t.id, (tx) =>
    tx
      .select({ bookingId: bookingEvents.bookingId, actor: bookingEvents.actor })
      .from(bookingEvents)
      .where(and(eq(bookingEvents.tenantId, t.id), eq(bookingEvents.type, "hold_expired"))),
  );
}

it("expires holds that ran out, in every tenant, and nothing else", async () => {
  const runOut = await hold(a, "2026-06-02T15:00:00Z", new Date(NOW.getTime() - MIN));
  const live = await hold(a, "2026-06-02T17:00:00Z", new Date(NOW.getTime() + 20 * MIN));
  const atNow = await hold(a, "2026-06-02T19:00:00Z", NOW);
  const otherTenant = await hold(b, "2026-06-02T15:00:00Z", new Date(NOW.getTime() - 90 * MIN));
  const confirmed = await admin.withTenant(a.id, (tx) =>
    insertBooking(tx, {
      tenantId: a.id,
      staffId: a.staffIds[0],
      serviceId: a.serviceIds.plain,
      clientId: a.clientIds[0],
      start: new Date("2026-05-20T15:00:00Z"),
    }),
  );

  expect(await expireHolds(NOW, only(a, b))).toBe(2);

  // Expired: the hold time goes with the status; the deposit stays pending for F9.7.
  expect(await rowOf(a, runOut)).toEqual({ status: "expired", hold: null, deposit: "pending" });
  expect(await rowOf(b, otherTenant)).toEqual({
    status: "expired",
    hold: null,
    deposit: "pending",
  });
  // A live hold, one ending exactly now ("ran out before now" is strict) and others stay.
  expect((await rowOf(a, live))?.status).toBe("pending_payment");
  expect((await rowOf(a, atNow))?.status).toBe("pending_payment");
  expect((await rowOf(a, confirmed))?.status).toBe("confirmed");
  expect(await rowOf(a, a.bookingId)).toMatchObject({ status: "confirmed" });

  expect(await eventsOf(a)).toEqual([{ bookingId: runOut, actor: "system" }]);
  expect(await eventsOf(b)).toEqual([{ bookingId: otherTenant, actor: "system" }]);
});

it("a second run, late or doubled, changes nothing", async () => {
  const id = await hold(a, "2026-06-02T15:00:00Z", new Date(NOW.getTime() - MIN));
  expect(await expireHolds(NOW, only(a))).toBe(1);
  expect(await expireHolds(new Date(NOW.getTime() + 3 * 60 * MIN), only(a))).toBe(0);
  expect(await rowOf(a, id)).toMatchObject({ status: "expired" });
  expect(await eventsOf(a)).toHaveLength(1);
});

it("two overlapping runs expire each hold once, with one event each", async () => {
  const ids: string[] = [];
  for (let i = 0; i < 6; i++) {
    const start = `2026-06-0${3 + Math.floor(i / 2)}T${i % 2 ? "15" : "18"}:00:00Z`;
    ids.push(await hold(a, start, new Date(NOW.getTime() - (i + 1) * MIN), i % 2));
  }
  const [x, y] = await Promise.all([expireHolds(NOW, only(a)), expireHolds(NOW, only(a))]);
  expect(x + y).toBe(6);
  for (const id of ids) expect((await rowOf(a, id))?.status).toBe("expired");
  const events = await eventsOf(a);
  expect(events).toHaveLength(6);
  expect(new Set(events.map((e) => e.bookingId))).toEqual(new Set(ids));
});

it("one tenant failing doesn't hold up the others; the run reports it, without details", async () => {
  await hold(a, "2026-06-02T15:00:00Z", new Date(NOW.getTime() - MIN));
  const bId = await hold(b, "2026-06-02T15:00:00Z", new Date(NOW.getTime() - MIN));
  const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const failing: EveryTenant = {
    tenantIds: async () => [a.id, b.id],
    withTenant: (id, fn) =>
      id === a.id
        ? Promise.reject(Object.assign(new Error("boom"), { code: "57014" }))
        : app.withTenant(id, fn),
  };
  const result = await expireHolds(NOW, failing).catch((e: unknown) => e);
  expect(result).toBeInstanceOf(ExpireHoldsError);
  expect(result).toMatchObject({ failedTenants: 1, expired: 1 });
  expect((result as Error).message).toBe("expire-holds failed for 1 tenant(s).");
  expect(error).toHaveBeenCalledWith(
    `expire-holds: tenant ${a.id} failed (57014); the next run retries it.`,
  );
  error.mockRestore();
  expect((await rowOf(b, bId))?.status).toBe("expired");
  // The next run picks up the tenant that failed.
  expect(await expireHolds(NOW, only(a, b))).toBe(1);
});

it("the app role lists every tenant through lookup.tenant_ids, and nothing but IDs", async () => {
  const ids = await tenantIds(app.pool);
  expect(ids).toEqual(expect.arrayContaining([a.id, b.id]));
  const { rows, fields } = await app.pool.query("select * from lookup.tenant_ids()");
  expect(fields.map((f) => f.name)).toEqual(["id"]);
  expect(rows.length).toBe(ids.length);
  // Row security still hides the tenants table itself from the app role outside withTenant.
  const visible = await app.pool.query("select count(*)::int as n from tenants");
  expect(visible.rows[0].n).toBe(0);
});
