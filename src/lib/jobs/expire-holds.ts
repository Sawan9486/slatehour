// The expire-holds job (ARCHITECTURE section 5): marks deposit holds that ran out
// as `expired`. Hourly from GitHub Actions through POST /api/cron/expire-holds.
//
// Availability never waits for this job: an expired hold is already free at `now` (slots/load.ts,
// tested in tests/integration/availability.test.ts). The job tidies the status so the dashboard
// and a late payment (F9.7) see `expired` rather than a pending booking whose time has passed.
//
// Window-based and idempotent: it acts on whatever has run out by `now`, so a late, skipped or
// doubled run gives the same result. Two runs at once can't expire a booking twice: the update
// takes the row, and only the run whose update returned it writes the event.
//
// The second half: every `refund_due` booking with a payment gets its refund asked for
// again, with the booking's own idempotency key, so a refund that failed or was never sent (a
// crash after the commit) goes through, and one that did go through isn't made twice.

import { and, eq, lt } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { bookingEvents, bookings } from "@/lib/db/schema";
import { appTenants, errorCode, JobFailure, type EveryTenant } from "./run-job";
import { refundDeposit, refundsDue, type DepositDeps } from "@/lib/payments/deposits";

export class ExpireHoldsError extends JobFailure {
  readonly failedTenants: number;
  readonly expired: number;
  constructor(failedTenants: number, expired: number) {
    super(`expire-holds failed for ${failedTenants} tenant(s).`, expired);
    this.name = "ExpireHoldsError";
    this.failedTenants = failedTenants;
    this.expired = expired;
  }
}

/**
 * One tenant, inside its withTenant transaction: pending_payment bookings whose hold ended before
 * `now` become `expired`, with the hold time cleared (only a pending booking has one) and a
 * `hold_expired` event by `system`. The deposit status is left as it is: a payment that arrives
 * later is handled by F9.7. Returns the IDs it expired.
 */
export async function expireHoldsInTenant(tx: Tx, now: Date): Promise<string[]> {
  const expired = await tx
    .update(bookings)
    .set({ status: "expired", holdExpiresAt: null, updatedAt: now })
    .where(and(eq(bookings.status, "pending_payment"), lt(bookings.holdExpiresAt, now)))
    .returning({ id: bookings.id, tenantId: bookings.tenantId });
  if (expired.length > 0) {
    await tx.insert(bookingEvents).values(
      expired.map((b) => ({
        tenantId: b.tenantId,
        bookingId: b.id,
        type: "hold_expired",
        actor: "system" as const,
        data: { at: now.toISOString() },
      })),
    );
  }
  return expired.map((b) => b.id);
}

/**
 * Every tenant, each in its own transaction, so one tenant's failure doesn't hold up the rest.
 * Returns how many bookings it expired; throws ExpireHoldsError (counts only, no tenant data)
 * after visiting them all if any tenant failed, so the job run is marked failed and the next
 * hourly run tries again.
 */
export async function expireHolds(
  now: Date,
  db: EveryTenant = appTenants,
  /** The payment provider; null when deposits are off (then there is nothing to refund). */
  payments: Pick<DepositDeps, "provider"> | null = null,
): Promise<number> {
  let expired = 0;
  let failed = 0;
  for (const tenantId of await db.tenantIds()) {
    try {
      expired += (await db.withTenant(tenantId, (tx) => expireHoldsInTenant(tx, now))).length;
      if (payments) {
        const deps = { provider: payments.provider, withTenant: db.withTenant };
        for (const bookingId of await db.withTenant(tenantId, refundsDue)) {
          const r = await refundDeposit(deps, tenantId, bookingId, now);
          if (!r.ok && r.code === "PROVIDER") failed += 1;
        }
      }
    } catch (error) {
      failed += 1;
      // The tenant ID and the Postgres code, never the error's text (it can quote row data).
      console.error(
        `expire-holds: tenant ${tenantId} failed (${errorCode(error)}); the next run retries it.`,
      );
    }
  }
  if (failed > 0) throw new ExpireHoldsError(failed, expired);
  return expired;
}
