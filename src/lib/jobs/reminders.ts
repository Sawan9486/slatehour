// The reminders job (PRD F11.3 to F11.5), hourly. A reminder is due for a confirmed booking that
// starts within the next 24 hours, was made more than 24 hours before it starts, and hasn't had
// one. The rule looks at the window, never at "what this hour should send", so a late or skipped
// run is caught up by the next.
//
// Each booking is claimed (reminder_sent_at set only where it is still null) in the same
// transaction that writes its email: two runs at once send one, and a failed write gives the
// claim back. Starter has no reminders (F16.1).

import { and, asc, eq, gt, isNull, lte, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { bookings, tenants } from "@/lib/db/schema";
import { limitsFor } from "@/lib/dashboard/plans";
import { writeReminderEmail, type EmailContext } from "@/lib/email/booking-emails";
import type { WrittenEmail } from "@/lib/email/send";
import { errorCode, JobFailure, type EveryTenant, type JobResult } from "./run-job";

/** Bookings one run looks at (F11.5); the caller asks again while `more` is true. */
export const REMINDER_BATCH = 50;
const DAY_MS = 86_400_000;

export type ReminderDeps = {
  db: EveryTenant;
  email: Pick<EmailContext, "appUrl" | "config">;
  /** After the commit: the owner's copies, when they are on. */
  deliver: (tenantId: string, written: WrittenEmail[]) => Promise<void>;
  batch?: number;
};

const isDue = (now: Date) =>
  and(
    eq(bookings.status, "confirmed"),
    isNull(bookings.reminderSentAt),
    gt(bookings.startAt, now),
    lte(bookings.startAt, new Date(now.getTime() + DAY_MS)),
    sql`${bookings.createdAt} < ${bookings.startAt} - interval '24 hours'`,
  );

async function dueReminders(tx: Tx, tenantId: string, now: Date, limit: number): Promise<string[]> {
  const [tenant] = await tx
    .select({ plan: tenants.plan })
    .from(tenants)
    .where(eq(tenants.id, tenantId));
  if (!tenant || !limitsFor(tenant.plan).reminders) return [];
  const rows = await tx
    .select({ id: bookings.id })
    .from(bookings)
    .where(isDue(now))
    .orderBy(asc(bookings.startAt), asc(bookings.id))
    .limit(limit);
  return rows.map((r) => r.id);
}

/** Claims the booking and writes its reminder, or null when another run already has. */
async function remind(
  tx: Tx,
  tenantId: string,
  bookingId: string,
  ctx: EmailContext,
): Promise<WrittenEmail | null> {
  const claimed = await tx
    .update(bookings)
    .set({ reminderSentAt: ctx.now })
    .where(and(eq(bookings.id, bookingId), isDue(ctx.now)))
    .returning({ id: bookings.id });
  return claimed.length > 0 ? writeReminderEmail(tx, tenantId, bookingId, ctx) : null;
}

export async function sendReminders(now: Date, deps: ReminderDeps): Promise<JobResult> {
  const batch = deps.batch ?? REMINDER_BATCH;
  let looked = 0;
  let sent = 0;
  let failed = 0;
  let more = false;
  for (const tenantId of await deps.db.tenantIds()) {
    const room = batch - looked;
    // One more than fits, to know whether to ask for another run.
    const due = await deps.db.withTenant(tenantId, (tx) =>
      dueReminders(tx, tenantId, now, room + 1),
    );
    if (due.length > room) more = true;
    for (const id of due.slice(0, room)) {
      looked += 1;
      try {
        const written = await deps.db.withTenant(tenantId, (tx) =>
          remind(tx, tenantId, id, { ...deps.email, now }),
        );
        if (!written) continue;
        sent += 1;
        await deps.deliver(tenantId, [written]);
      } catch (error) {
        failed += 1;
        console.error(
          `reminders: booking ${id} failed (${errorCode(error)}); the next run retries.`,
        );
      }
    }
    if (more) break;
  }
  if (failed > 0) throw new JobFailure(`${failed} reminder(s) failed, ${sent} sent.`, sent);
  return { processed: sent, more };
}
