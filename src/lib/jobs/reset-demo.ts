// The nightly demo reset (PRD F18.2, F18.3), through POST /api/cron/reset-demo. Each demo business
// goes back to its seed for today's date: settings, plan, staff, services, hours, bookings,
// clients and outbox. Uploads are deleted and test subscriptions visitors started are canceled.
//
// It can only touch the two seeded businesses, and only while they are marked is_demo: the
// deleting is done by demo.clear_tenant() in the database (migration 0011), which refuses any
// other tenant whatever this file asks.
//
// Kept: bookings visitors made in the last 24 hours, with their client, history and emails, so a
// confirmation page opened just before the reset still works. A seeded booking in their way gives
// way. Each business is one transaction: a visitor sees the old state or the new one.

import { and, desc, eq, gt, inArray, notInArray, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import {
  billingSubscriptions,
  bookingEvents,
  bookings,
  clients,
  emailLog,
  tenants,
} from "@/lib/db/schema";
import { ACTIVE_BOOKING_STATUSES } from "@/lib/db/values";
import { ENDED } from "@/lib/billing/subscribe";
import { insertBookings } from "@/lib/booking/create";
import { unusableTokenHash } from "@/lib/booking/tokens";
import { localDateOf } from "@/lib/dates";
import type { BillingProvider } from "@/lib/payments/billing-provider";
import { readSubscriptionMarker } from "@/lib/payments/marker";
import type { TenantDef } from "@/lib/seed/data";
import { generateTenantSeed, type SeedRows } from "@/lib/seed/generate";
import { writeSeedOutbox } from "@/lib/seed/outbox";
import { isSeededId, stableUuid } from "@/lib/seed/random";
import { DEMO_TENANTS, insertSeedRows } from "@/lib/seed/run";
import type { UploadStorage } from "@/lib/uploads/storage";
import { errorCode, JobFailure, type EveryTenant, type JobResult } from "./run-job";

const DAY_MS = 86_400_000;
/** Emails kept in each demo outbox (F18.2). */
export const OUTBOX_KEEP = 500;

export type ResetDeps = {
  withTenant: EveryTenant["withTenant"];
  appUrl: string;
  /** Null when billing or uploads are off: then there is nothing of that kind to clear. */
  billing: BillingProvider | null;
  storage: UploadStorage | null;
  /** Old rows of the tables without a tenant: job_runs and rate limits. */
  tidy: (now: Date) => Promise<void>;
  tenants?: TenantDef[];
};

export async function resetDemo(now: Date, deps: ResetDeps): Promise<JobResult> {
  let done = 0;
  let failed = 0;
  for (const def of deps.tenants ?? DEMO_TENANTS) {
    try {
      if (await resetTenant(def, now, deps)) done += 1;
    } catch (error) {
      failed += 1;
      console.error(`reset-demo: ${def.slug} failed (${errorCode(error)}); the next run retries.`);
    }
  }
  await deps.tidy(now);
  if (failed > 0) throw new JobFailure(`${failed} demo business(es) failed, ${done} reset.`, done);
  return { processed: done, more: false };
}

async function resetTenant(def: TenantDef, now: Date, deps: ResetDeps): Promise<boolean> {
  const tenantId = stableUuid(`${def.slug}/tenant`);
  const isDemo = await deps.withTenant(tenantId, async (tx) => {
    const [t] = await tx
      .select({ isDemo: tenants.isDemo })
      .from(tenants)
      .where(eq(tenants.id, tenantId));
    return t?.isDemo ?? false;
  });
  if (!isDemo) {
    console.error(`reset-demo: ${def.slug} isn't a demo business in this database; left alone.`);
    return false;
  }
  const left = deps.billing ? await cancelSubscriptions(deps.billing, deps, tenantId) : 0;

  const today = localDateOf(now, def.timezone);
  const rows = generateTenantSeed(def, today, {
    tokenHash: unusableTokenHash,
    now,
    busyToday: true,
  });
  await deps.withTenant(tenantId, async (tx) => {
    const kept = await recentVisitorBookings(tx, rows, now);
    const cleared = await tx.execute<{ ok: boolean }>(sql`select demo.clear_tenant() as ok`);
    if (!cleared.rows[0]?.ok) throw new Error("Not a demo tenant.");
    await restoreSettings(tx, rows, now);
    makeRoomFor(kept, rows);
    await insertSeedRows(tx, rows);
    await writeSeedOutbox(tx, rows, now, deps.appUrl);
    await putBack(tx, kept);
    await trimOutbox(tx, tenantId);
  });
  if (deps.storage) await deps.storage.remove(await deps.storage.list(tenantId));
  if (left > 0) throw new JobFailure(`${left} subscription(s) couldn't be canceled.`, 0);
  return true;
}

/**
 * Cancels, at once, every subscription this business has that could still charge. Only in test
 * mode, and only one whose own notes at Razorpay say Slatehour and this business: the account is
 * shared. Returns how many are left for the next run.
 */
async function cancelSubscriptions(
  billing: BillingProvider,
  deps: ResetDeps,
  tenantId: string,
): Promise<number> {
  if (!billing.keyId.startsWith("rzp_test_")) throw new Error("Test mode only.");
  const open = await deps.withTenant(tenantId, (tx) =>
    tx
      .select({ id: billingSubscriptions.id })
      .from(billingSubscriptions)
      .where(notInArray(billingSubscriptions.status, [...ENDED])),
  );
  const mark = (id: string, status: string) =>
    deps.withTenant(tenantId, (tx) =>
      tx.update(billingSubscriptions).set({ status }).where(eq(billingSubscriptions.id, id)),
    );
  let left = 0;
  for (const { id } of open) {
    const now = await billing.getSubscription(id);
    if (!now.ok) {
      // Razorpay has no such subscription: nothing to cancel. Anything else is tried again.
      if (now.error.status === 400 || now.error.status === 404) await mark(id, "expired");
      else left += 1;
      continue;
    }
    if (readSubscriptionMarker(now.value.notes)?.tenantId !== tenantId) {
      console.error("reset-demo: a subscription without this business's marker was left alone.");
      continue;
    }
    let status = now.value.status;
    if (!(ENDED as readonly string[]).includes(status)) {
      const r = await billing.cancel(id, false);
      // One never paid for takes no money, and Razorpay may refuse to cancel it.
      if (!r.ok && status !== "created") {
        left += 1;
        continue;
      }
      status = r.ok ? r.value.status : "expired";
    }
    await mark(id, status);
  }
  return left;
}

type Kept = {
  bookings: (typeof bookings.$inferSelect)[];
  clients: (typeof clients.$inferSelect)[];
  events: (typeof bookingEvents.$inferSelect)[];
  emails: (typeof emailLog.$inferSelect)[];
};

/** Bookings made by visitors in the last day, for people and services that the seed still has. */
async function recentVisitorBookings(tx: Tx, rows: SeedRows, now: Date): Promise<Kept> {
  const recent = await tx
    .select()
    .from(bookings)
    .where(gt(bookings.createdAt, new Date(now.getTime() - DAY_MS)));
  const people = new Set(rows.staff.map((s) => s.id));
  const offered = new Set(rows.services.map((s) => s.id));
  const mine = recent.filter(
    (b) => !isSeededId(b.id) && people.has(b.staffId) && offered.has(b.serviceId),
  );
  if (mine.length === 0) return { bookings: [], clients: [], events: [], emails: [] };
  const ids = mine.map((b) => b.id);
  return {
    bookings: mine,
    clients: await tx
      .select()
      .from(clients)
      .where(inArray(clients.id, [...new Set(mine.map((b) => b.clientId))])),
    events: await tx.select().from(bookingEvents).where(inArray(bookingEvents.bookingId, ids)),
    emails: await tx.select().from(emailLog).where(inArray(emailLog.bookingId, ids)),
  };
}

const holdsTime = (status: string) =>
  (ACTIVE_BOOKING_STATUSES as readonly string[]).includes(status);

/** Drops the seeded bookings that would overlap a kept one (the database allows no overlap). */
function makeRoomFor(kept: Kept, rows: SeedRows): void {
  const taken = kept.bookings.filter((b) => holdsTime(b.status));
  const gone = new Set(
    rows.bookings
      .filter(
        (s) =>
          holdsTime(s.status) &&
          taken.some(
            (b) =>
              b.staffId === s.staffId &&
              b.blockStartAt < s.blockEndAt &&
              s.blockStartAt < b.blockEndAt,
          ),
      )
      .map((s) => s.id!),
  );
  rows.bookings = rows.bookings.filter((b) => !gone.has(b.id!));
  rows.events = rows.events.filter((e) => !gone.has(e.bookingId));
}

async function putBack(tx: Tx, kept: Kept): Promise<void> {
  const clientId = new Map<string, string>();
  for (const c of kept.clients) {
    // A seeded client's ID now belongs to someone else in today's seed, so it gets a new one.
    const { id, ...rest } = c;
    await tx
      .insert(clients)
      .values(isSeededId(id) ? rest : c)
      .onConflictDoNothing({ target: [clients.tenantId, clients.email] });
    const [row] = await tx
      .select({ id: clients.id })
      .from(clients)
      .where(and(eq(clients.tenantId, c.tenantId), sql`${clients.email} = ${c.email}`));
    clientId.set(id, row!.id);
  }
  await insertBookings(
    tx,
    kept.bookings.map((b) => ({ ...b, clientId: clientId.get(b.clientId)! })),
    kept.events,
  );
  // As they were written the first time, to the letter (lib/email/send.ts wrote them).
  if (kept.emails.length > 0) await tx.insert(emailLog).values(kept.emails);
}

async function restoreSettings(tx: Tx, rows: SeedRows, now: Date): Promise<void> {
  const t = rows.tenant;
  await tx
    .update(tenants)
    .set({
      name: t.name,
      phone: t.phone,
      email: t.email,
      address: t.address,
      intro: t.intro,
      accentHex: t.accentHex,
      logoUrl: t.logoUrl ?? null,
      coverUrl: t.coverUrl ?? null,
      cancellationWindowHours: t.cancellationWindowHours,
      minNoticeMinutes: t.minNoticeMinutes,
      horizonDays: t.horizonDays,
      slotStepMinutes: t.slotStepMinutes,
      plan: t.plan,
      subscriptionStatus: t.subscriptionStatus,
      billingSubscriptionId: null,
      billingEventAt: null,
      pastDueSince: null,
      updatedAt: now,
    })
    .where(eq(tenants.id, t.id!));
}

async function trimOutbox(tx: Tx, tenantId: string): Promise<void> {
  const old = tx
    .select({ id: emailLog.id })
    .from(emailLog)
    .where(eq(emailLog.tenantId, tenantId))
    .orderBy(desc(emailLog.createdAt), desc(emailLog.id))
    .offset(OUTBOX_KEEP);
  await tx.delete(emailLog).where(inArray(emailLog.id, old));
}
