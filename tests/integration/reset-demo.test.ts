// PRD F18.2, F18.3: the nightly reset against real Postgres as the app role, on the
// real demo businesses in the test database, with a fake Razorpay and a folder for uploads. The
// business that isn't a demo one is the point of half of it: it must come out exactly as it was.
import { mkdtempSync, rmSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { and, count, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { createDatabase, type Database } from "@/lib/db/client";
import { tidyGlobalTables } from "@/lib/db/job-runs";
import {
  billingSubscriptions,
  bookingEvents,
  bookings,
  clients,
  emailLog,
  memberships,
  services,
  staff,
  tenants,
  workingHours,
} from "@/lib/db/schema";
import { DEMO_ACCOUNTS } from "@/lib/auth/demo-accounts";
import { hashManageToken } from "@/lib/booking/tokens";
import { addDays, localDateOf, startOfLocalDay } from "@/lib/dates";
import { writeBookedEmails } from "@/lib/email/booking-emails";
import { OUTBOX_KEEP, resetDemo, type ResetDeps } from "@/lib/jobs/reset-demo";
import type { BillingProvider, SubscriptionInfo } from "@/lib/payments/billing-provider";
import type { ProviderError } from "@/lib/payments/provider";
import { bookPublic } from "@/lib/public/book";
import { JUNIPER, STONECROP } from "@/lib/seed/data";
import { stableUuid } from "@/lib/seed/random";
import { seedDemoTenants } from "@/lib/seed/run";
import { folderStorage } from "@/lib/uploads/storage";
import { saveImage } from "@/lib/uploads/tenant-images";
import { testDatabaseUrls } from "../test-database";
import { adminDb, appDb, createMiniTenant, pgCode, type MiniTenant } from "./helpers";

const PEPPER = "test-pepper-reset-0123456789abcdef0123456789";
const J = stableUuid("juniper-row/tenant");
const C = stableUuid("stonecrop/tenant");
/** Tuesday 13 October 2026, 4:00 AM in Austin: when the workflow runs. */
const NOW = new Date("2026-10-13T09:00:00Z");
const TODAY = "2026-10-13";

let admin: Database;
let app: Database;
let other: MiniTenant;
const dir = mkdtempSync(path.join(tmpdir(), "slatehour-reset-uploads-"));
const storage = folderStorage(dir);

type Sub = { status: string; notes: Record<string, string>; fails?: ProviderError };
/** A Razorpay with these subscriptions in it, listing what it was asked to cancel. */
function razorpay(subs: Record<string, Sub>, keyId = "rzp_test_FAKE0000") {
  const canceled: string[] = [];
  const info = (id: string): SubscriptionInfo => ({
    id,
    planId: "plan_Studio000001",
    status: subs[id]!.status,
    currentEnd: null,
    chargeAt: null,
    hasScheduledChanges: false,
    changeScheduledAt: null,
    paymentMethod: "card",
    notes: subs[id]!.notes,
  });
  const never = () => Promise.reject(new Error("The reset must not call this."));
  const billing: BillingProvider = {
    keyId,
    getSubscription: async (id) =>
      subs[id]
        ? { ok: true, value: info(id) }
        : { ok: false, error: { status: 400, code: "BAD_REQUEST_ERROR", description: "no id" } },
    cancel: async (id, atCycleEnd) => {
      canceled.push(`${id} ${atCycleEnd}`);
      if (subs[id]!.fails) return { ok: false, error: subs[id]!.fails };
      subs[id]!.status = "cancelled";
      return { ok: true, value: info(id) };
    },
    createSubscription: never,
    changePlan: never,
    listInvoices: never,
    checkoutSignatureMatches: () => false,
  };
  return { billing, canceled };
}
const deps = (over: Partial<ResetDeps> = {}): ResetDeps => ({
  withTenant: app.withTenant,
  appUrl: "http://localhost:3200",
  billing: null,
  storage,
  tidy: (now) => tidyGlobalTables(app.pool, now),
  ...over,
});

/** Every row of one tenant, table by table, as text. */
async function everything(tenantId: string): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  const { rows } = await admin.pool.query<{ name: string }>(`
    select c.relname as name from pg_class c
    join pg_attribute a on a.attrelid = c.oid and a.attname = 'tenant_id'
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relrowsecurity`);
  await admin.withTenant(tenantId, async (tx) => {
    for (const t of ["tenants", ...rows.map((r) => r.name)]) {
      const r = await tx.execute<{ row: string }>(
        sql`select x::text as row from ${sql.identifier(t)} x order by 1`,
      );
      out[t] = r.rows.map((x) => x.row);
    }
  });
  return out;
}
const on = <T>(id: string, fn: Parameters<Database["withTenant"]>[1]) =>
  admin.withTenant(id, fn) as Promise<T>;

beforeAll(async () => {
  admin = adminDb();
  app = appDb(4);
  other = await createMiniTenant(admin, `reset-o-${randomUUID().slice(0, 8)}`);
  const db = createDatabase(testDatabaseUrls().adminUrl, { max: 1 });
  await seedDemoTenants(db, "2026-10-01", { appUrl: "http://localhost:3200" });
  await db.end();
});
afterAll(async () => {
  await admin.withTenant(other.id, (tx) => tx.delete(tenants).where(eq(tenants.id, other.id)));
  // The other files expect the seed for the usual date.
  await seedDemoTenants(admin, "2026-05-12", { appUrl: "http://localhost:3200" });
  await app.end();
  await admin.end();
  rmSync(dir, { recursive: true, force: true });
});

describe("what the reset may touch", () => {
  it("leaves a business that isn't a demo one exactly as it was", async () => {
    await saveImage({ storage, withTenant: app.withTenant }, other, "logo", {
      name: "l.svg",
      bytes: new TextEncoder().encode('<svg viewBox="0 0 9 9"><path d="M0 0h9"/></svg>'),
    });
    await app.withTenant(other.id, (tx) =>
      tx.insert(billingSubscriptions).values({
        id: "sub_NOTDEMO00001",
        tenantId: other.id,
        plan: "studio",
        status: "active",
      }),
    );
    const before = await everything(other.id);
    const { billing, canceled } = razorpay({
      sub_NOTDEMO00001: { status: "active", notes: { app: "slatehour", tenant_id: other.id } },
    });
    expect(await resetDemo(NOW, deps({ billing }))).toEqual({ processed: 2, more: false });
    expect(await everything(other.id)).toEqual(before);
    expect(await storage.list(other.id)).toHaveLength(1);
    expect(canceled).toEqual([]);
  });

  it("refuses a seeded business that is no longer marked demo", async () => {
    await on(J, (tx) => tx.update(tenants).set({ isDemo: false }).where(eq(tenants.id, J)));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const before = await everything(J);
      expect(await resetDemo(NOW, deps())).toEqual({ processed: 1, more: false });
      expect(await everything(J)).toEqual(before);
    } finally {
      spy.mockRestore();
      await on(J, (tx) => tx.update(tenants).set({ isDemo: true }).where(eq(tenants.id, J)));
    }
  });

  it("the database refuses too: the function clears only the current, demo tenant", async () => {
    const before = await everything(other.id);
    const clear = (id: string) =>
      app.withTenant(id, async (tx) => {
        const r = await tx.execute<{ ok: boolean }>(sql`select demo.clear_tenant() as ok`);
        return r.rows[0]!.ok;
      });
    expect(await clear(other.id)).toBe(false);
    expect(await clear(randomUUID())).toBe(false);
    // Outside withTenant there is no tenant, so nothing at all.
    const { rows } = await app.pool.query("select demo.clear_tenant() as ok");
    expect(rows).toEqual([{ ok: false }]);
    expect(await everything(other.id)).toEqual(before);
    // The app role still can't delete these itself, or mark a business as a demo.
    for (const run of [
      (id: string) =>
        app.withTenant(id, (tx) => tx.delete(bookings).where(eq(bookings.tenantId, id))),
      (id: string) => app.withTenant(id, (tx) => tx.delete(tenants).where(eq(tenants.id, id))),
      (id: string) => app.withTenant(id, (tx) => tx.update(tenants).set({ isDemo: true })),
    ]) {
      expect(await run(other.id).then(() => "ok", pgCode)).toBe("42501");
    }
  });
});

describe("back to the seed", () => {
  it("restores settings, accent, plan, staff, services and hours, whatever a visitor did", async () => {
    const dana = stableUuid("juniper-row/staff/dana");
    await app.withTenant(J, async (tx) => {
      await tx.update(tenants).set({
        plan: "starter",
        subscriptionStatus: "past_due",
        pastDueSince: NOW,
        accentHex: "#123456",
        intro: "Rude words",
        phone: null,
        coverUrl: "/x.jpg",
        cancellationWindowHours: 0,
      });
      await tx.update(staff).set({ active: false, displayName: "Zed" });
      await tx.insert(staff).values({ tenantId: J, displayName: "Visitor", initials: "V" });
      await tx.update(services).set({ priceCents: 100, depositCents: 0, active: false });
      await tx.delete(workingHours).where(eq(workingHours.staffId, dana));
    });
    await saveImage(
      { storage, withTenant: app.withTenant },
      { id: J, slug: "juniper-row" },
      "logo",
      {
        name: "l.svg",
        bytes: new TextEncoder().encode('<svg viewBox="0 0 9 9"><path d="M0 0h9"/></svg>'),
      },
    );
    expect(await storage.list(J)).toHaveLength(1);

    expect((await resetDemo(NOW, deps())).processed).toBe(2);
    expect(await storage.list(J)).toEqual([]);
    const [t] = await on<(typeof tenants.$inferSelect)[]>(J, (tx) => tx.select().from(tenants));
    expect(t).toMatchObject({
      accentHex: JUNIPER.accentHex,
      plan: "studio",
      subscriptionStatus: "active",
      billingSubscriptionId: null,
      pastDueSince: null,
      phone: JUNIPER.phone,
      intro: JUNIPER.intro,
      logoUrl: null,
      coverUrl: "/images/juniper-row-cover.jpg",
      cancellationWindowHours: 24,
      isDemo: true,
    });
    const [s] = await on<(typeof tenants.$inferSelect)[]>(C, (tx) => tx.select().from(tenants));
    expect(s).toMatchObject({ accentHex: STONECROP.accentHex, plan: "practice" });
    const people = await on<(typeof staff.$inferSelect)[]>(J, (tx) =>
      tx.select().from(staff).orderBy(staff.sortOrder),
    );
    expect(people.map((p) => [p.displayName, p.active])).toEqual(
      JUNIPER.staff.map((p) => [p.displayName, true]),
    );
    const prices = await on<{ name: string; price: number }[]>(J, (tx) =>
      tx.select({ name: services.name, price: services.priceCents }).from(services),
    );
    expect(new Map(prices.map((p) => [p.name, p.price]))).toEqual(
      new Map(JUNIPER.services.map((p) => [p.name, p.priceCents])),
    );
    // The one-click accounts still belong here, tied to the same people.
    const members = await on<(typeof memberships.$inferSelect)[]>(J, (tx) =>
      tx.select().from(memberships),
    );
    expect(members.find((m) => m.userId === DEMO_ACCOUNTS.dana.userId)).toMatchObject({
      role: "owner",
      staffId: dana,
    });
  });

  it("fills the calendar around today, on whichever day it runs", async () => {
    // Two weeks of nights, Sundays and Mondays (when the salon is closed) included.
    for (let d = 0; d < 14; d += 1) {
      const at = new Date(NOW.getTime() + d * 86_400_000);
      await resetDemo(at, deps());
      for (const def of [JUNIPER, STONECROP]) {
        const id = stableUuid(`${def.slug}/tenant`);
        const today = localDateOf(at, def.timezone);
        const day = (n: number) => startOfLocalDay(addDays(today, n), def.timezone);
        const n = async (from: Date, to: Date) =>
          (
            await on<{ n: number }[]>(id, (tx) =>
              tx
                .select({ n: count() })
                .from(bookings)
                .where(
                  and(
                    gte(bookings.startAt, from),
                    lt(bookings.startAt, to),
                    eq(bookings.status, "confirmed"),
                  ),
                ),
            )
          )[0]!.n;
        const weekday = ((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
        const open = def.staff.some((p) => p.hours[weekday as 1]);
        const booked = await n(day(0), day(1));
        if (open) expect(booked, `${def.slug} ${today}`).toBeGreaterThanOrEqual(4);
        else expect(booked).toBe(0);
        expect(await n(day(0), day(7)), `${def.slug} week of ${today}`).toBeGreaterThan(40);
      }
    }
  }, 120_000);

  it("writes nothing from the future, and leaves some reminders for the next hourly run", async () => {
    await resetDemo(NOW, deps());
    for (const id of [J, C]) {
      const [r] = await on<{ latest: Date; n: number }[]>(id, (tx) =>
        tx
          .select({
            latest: sql<Date>`max(${emailLog.createdAt})`.mapWith(emailLog.createdAt),
            n: count(),
          })
          .from(emailLog),
      );
      expect(r!.latest.getTime()).toBeLessThanOrEqual(NOW.getTime());
      expect(r!.n).toBeGreaterThan(30);
      const [b] = await on<{ latest: Date }[]>(id, (tx) =>
        tx
          .select({ latest: sql<Date>`max(${bookings.createdAt})`.mapWith(bookings.createdAt) })
          .from(bookings),
      );
      expect(b!.latest.getTime()).toBeLessThanOrEqual(NOW.getTime());
    }
  });
});

describe("visitors' bookings", () => {
  const book = async (first: string, made: Date, start: string, email: string) => {
    const token = await app.withTenant(J, async (tx) => {
      const r = await bookPublic(tx, {
        tenantId: J,
        slot: {
          serviceId: stableUuid("juniper-row/service/mens-cut"),
          staffId: stableUuid("juniper-row/staff/teo"),
          start: new Date(start),
        },
        details: { firstName: first, lastName: "Visitor", email, phone: null, note: null },
        now: made,
        pepper: PEPPER,
      });
      if (!r.ok) throw new Error(r.code);
      await tx.update(bookings).set({ createdAt: made }).where(eq(bookings.id, r.bookingId));
      await writeBookedEmails(tx, J, r.bookingId, {
        appUrl: "http://localhost:3200",
        config: { mode: "outbox" },
        now: made,
      });
      return r;
    });
    return token;
  };
  const find = (id: string) =>
    on<(typeof bookings.$inferSelect)[]>(J, (tx) =>
      tx.select().from(bookings).where(eq(bookings.id, id)),
    );

  it("keeps the last day's, with its link, client, history and emails; older ones go", async () => {
    // A quiet book, so the times are free: only the seeded people and services.
    await resetDemo(new Date(NOW.getTime() - 2 * 86_400_000), deps());
    await on(J, async (tx) => {
      await tx.delete(emailLog);
      await tx.delete(bookingEvents);
      await tx.delete(bookings);
    });
    const [someone] = await on<{ email: string }[]>(J, (tx) =>
      tx.select({ email: clients.email }).from(clients).orderBy(desc(clients.createdAt)).limit(1),
    );
    const recent = await book(
      "Rita",
      new Date(NOW.getTime() - 3_600_000),
      "2026-10-14T20:00:00Z",
      "rita@example.com",
    );
    // Someone typed a seeded client's address.
    const shared = await book(
      "Sam",
      new Date(NOW.getTime() - 7_200_000),
      "2026-10-15T20:00:00Z",
      someone!.email,
    );
    const old = await book(
      "Olga",
      new Date(NOW.getTime() - 25 * 3_600_000),
      "2026-10-16T20:00:00Z",
      "olga@example.com",
    );
    const [before] = await find(recent.bookingId);
    const emailsOf = (id: string) =>
      on<(typeof emailLog.$inferSelect)[]>(J, (tx) =>
        tx.select().from(emailLog).where(eq(emailLog.bookingId, id)).orderBy(emailLog.kind),
      );
    const emails = await emailsOf(recent.bookingId);
    expect(emails.length).toBeGreaterThan(0);

    await resetDemo(NOW, deps());
    const [after] = await find(recent.bookingId);
    expect(after).toEqual(before);
    expect(after!.manageTokenHash.equals(hashManageToken(recent.token, PEPPER))).toBe(true);
    expect(await emailsOf(recent.bookingId)).toEqual(emails);
    const [client] = await on<(typeof clients.$inferSelect)[]>(J, (tx) =>
      tx.select().from(clients).where(eq(clients.id, after!.clientId)),
    );
    expect(client).toMatchObject({ firstName: "Rita", email: "rita@example.com" });
    const events = await on<{ type: string }[]>(J, (tx) =>
      tx.select().from(bookingEvents).where(eq(bookingEvents.bookingId, recent.bookingId)),
    );
    expect(events.map((e) => e.type)).toEqual(["created"]);

    const [mine] = await find(shared.bookingId);
    const [theirs] = await on<(typeof clients.$inferSelect)[]>(J, (tx) =>
      tx.select().from(clients).where(eq(clients.id, mine!.clientId)),
    );
    expect(theirs!.email).toBe(someone!.email);
    expect(await find(old.bookingId)).toEqual([]);

    // The next night it is a day old, and goes.
    await resetDemo(new Date(NOW.getTime() + 86_400_000), deps());
    expect(await find(recent.bookingId)).toEqual([]);
    const gone = await on<unknown[]>(J, (tx) =>
      tx.select().from(clients).where(eq(clients.email, "rita@example.com")),
    );
    expect(gone).toEqual([]);
  });
});

describe("visitors' test subscriptions", () => {
  const add = (id: string, status: string) =>
    app.withTenant(J, (tx) =>
      tx.insert(billingSubscriptions).values({ id, tenantId: J, plan: "practice", status }),
    );
  const left = () =>
    on<{ id: string; status: string }[]>(J, (tx) =>
      tx
        .select({ id: billingSubscriptions.id, status: billingSubscriptions.status })
        .from(billingSubscriptions)
        .orderBy(billingSubscriptions.id),
    );
  const ours = { app: "slatehour", tenant_id: J, plan: "practice" };
  afterEach(() =>
    on(J, (tx) => tx.delete(billingSubscriptions).where(eq(billingSubscriptions.tenantId, J))),
  );

  it("cancels ours at once and forgets them, and touches nobody else's", async () => {
    await add("sub_ACTIVE000001", "active");
    await add("sub_UNPAID000001", "created");
    await add("sub_ENDED0000001", "cancelled");
    await add("sub_ANOTHERAPP01", "active");
    await add("sub_OTHER0000001", "active");
    await app.withTenant(J, (tx) =>
      tx.update(tenants).set({ plan: "practice", billingSubscriptionId: "sub_ACTIVE000001" }),
    );
    const { billing, canceled } = razorpay({
      sub_ACTIVE000001: { status: "active", notes: ours },
      sub_UNPAID000001: {
        status: "created",
        notes: ours,
        fails: { status: 400, code: "BAD_REQUEST_ERROR", description: "not cancellable" },
      },
      sub_ANOTHERAPP01: { status: "active", notes: { app: "another-app", tenant_id: J } },
      sub_OTHER0000001: { status: "active", notes: { ...ours, tenant_id: other.id } },
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect((await resetDemo(NOW, deps({ billing }))).processed).toBe(2);
    spy.mockRestore();
    expect(canceled).toEqual(["sub_ACTIVE000001 false", "sub_UNPAID000001 false"]);
    expect((await left()).map((s) => s.id)).toEqual(["sub_ANOTHERAPP01", "sub_OTHER0000001"]);
    const [t] = await on<(typeof tenants.$inferSelect)[]>(J, (tx) => tx.select().from(tenants));
    expect(t).toMatchObject({ plan: "studio", billingSubscriptionId: null });
  });

  it("keeps one Razorpay didn't cancel, says so, and still resets the rest", async () => {
    await add("sub_STUCK0000001", "active");
    const subs: Record<string, Sub> = {
      sub_STUCK0000001: {
        status: "active",
        notes: ours,
        fails: { status: 502, code: "SERVER_ERROR", description: "down" },
      },
    };
    await app.withTenant(J, (tx) => tx.update(tenants).set({ plan: "starter" }));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const first = razorpay(subs);
    await expect(resetDemo(NOW, deps({ billing: first.billing }))).rejects.toMatchObject({
      processed: 1,
    });
    spy.mockRestore();
    expect(await left()).toEqual([{ id: "sub_STUCK0000001", status: "active" }]);
    const [t] = await on<(typeof tenants.$inferSelect)[]>(J, (tx) => tx.select().from(tenants));
    expect(t!.plan).toBe("studio");
    delete subs.sub_STUCK0000001!.fails;
    await resetDemo(NOW, deps({ billing: razorpay(subs).billing }));
    expect(await left()).toEqual([]);
  });

  it("never uses anything but a test key", async () => {
    await add("sub_ACTIVE000001", "active");
    const live = razorpay({ sub_ACTIVE000001: { status: "active", notes: ours } }, "rzp_live_X");
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(resetDemo(NOW, deps({ billing: live.billing }))).rejects.toThrow();
    spy.mockRestore();
    expect(live.canceled).toEqual([]);
  });
});

describe("tidying up", () => {
  it("trims each outbox to 500, job runs to 30 days, and old rate limits", async () => {
    expect(OUTBOX_KEEP).toBe(500);
    const old = new Date(NOW.getTime() - 31 * 86_400_000);
    await app.pool.query(
      "insert into job_runs (job, started_at) values ('reminders', $1), ('reminders', $2)",
      [old, NOW],
    );
    await app.pool.query(
      "insert into rate_limits (key, window_start, count) values ('t:old', $1, 1), ('t:new', $2, 1)",
      [old, NOW],
    );
    await resetDemo(NOW, deps());
    const runs = await app.pool.query("select 1 from job_runs where started_at = any($1)", [
      [old, NOW],
    ]);
    expect(runs.rowCount).toBe(1);
    const keys = await app.pool.query("select key from rate_limits where key like 't:%'");
    expect(keys.rows).toEqual([{ key: "t:new" }]);
    await app.pool.query("delete from rate_limits where key like 't:%'");
    await app.pool.query("delete from job_runs where started_at = $1", [NOW]);
  });

  it("two resets at once take turns and end the same", async () => {
    const runs = await Promise.all([resetDemo(NOW, deps()), resetDemo(NOW, deps())]);
    expect(runs.map((r) => r.processed)).toEqual([2, 2]);
    const [n] = await on<{ n: number }[]>(J, (tx) =>
      tx
        .select({ n: count() })
        .from(staff)
        .where(inArray(staff.active, [true])),
    );
    expect(n!.n).toBe(JUNIPER.staff.length);
    expect(localDateOf(NOW, "America/Chicago")).toBe(TODAY);
  });
});
