// The demo outbox's seeded history (DEMO_DATA.md section 4: about 45 emails per tenant): the
// confirmation for each of the last 30 bookings made, the 4 most recent cancellations (with
// their confirmations), and the 10 most recent day-before reminders. Written with the real templates, each at the time it
// would have gone out, inside the seed's own transaction.

import { eq } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { bookings } from "@/lib/db/schema";
import {
  writeBookedEmails,
  writeCanceledEmail,
  writeReminderEmail,
  type EmailContext,
} from "@/lib/email/booking-emails";
import type { SeedRows } from "./generate";

export const OUTBOX_RECENT_BOOKINGS = 30;
export const OUTBOX_REMINDERS = 10;
export const OUTBOX_CANCELLATIONS = 4;
const DAY_MS = 86_400_000;

export type OutboxItem = {
  bookingId: string;
  kind: "confirmed" | "canceled" | "reminder";
  at: Date;
  sequence?: number;
};

type Row = SeedRows["bookings"][number];
const time = (d: Date | null | undefined) => (d ? d.getTime() : Number.NaN);

/** Which emails the seed writes, and when; pure, so it can be tested without a database. */
export function planOutbox(rows: Row[], now: Date): OutboxItem[] {
  const made = rows.filter(
    (b) =>
      b.status !== "pending_payment" &&
      b.status !== "expired" &&
      time(b.createdAt) <= now.getTime(),
  );
  const recent = [...made]
    .sort(
      (a, b) => time(b.createdAt) - time(a.createdAt) || String(a.id).localeCompare(String(b.id)),
    )
    .slice(0, OUTBOX_RECENT_BOOKINGS);
  // The most recent cancellations, each with its own (older) confirmation, so the outbox shows
  // SEQUENCE going from 0 to 1.
  const canceled = made
    .filter((b) => b.status === "canceled" && time(b.canceledAt) <= now.getTime())
    .sort(
      (a, b) => time(b.canceledAt) - time(a.canceledAt) || String(a.id).localeCompare(String(b.id)),
    )
    .slice(0, OUTBOX_CANCELLATIONS);
  const confirmedOf = new Map([...recent, ...canceled].map((b) => [b.id!, b]));
  const items: OutboxItem[] = [];
  for (const b of confirmedOf.values()) {
    items.push({ bookingId: b.id!, kind: "confirmed", at: b.createdAt!, sequence: 0 });
  }
  for (const b of canceled) {
    items.push({ bookingId: b.id!, kind: "canceled", at: b.canceledAt!, sequence: 1 });
  }
  const reminders = made
    .map((b) => ({ b, at: new Date(time(b.startAt) - DAY_MS) }))
    .filter(
      ({ b, at }) =>
        at.getTime() <= now.getTime() &&
        at.getTime() > time(b.createdAt) &&
        !(b.status === "canceled" && time(b.canceledAt) <= at.getTime()),
    )
    .sort((x, y) => y.at.getTime() - x.at.getTime() || String(x.b.id).localeCompare(String(y.b.id)))
    .slice(0, OUTBOX_REMINDERS);
  for (const { b, at } of reminders) items.push({ bookingId: b.id!, kind: "reminder", at });
  return items.sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** Writes the planned emails, and the booking fields they imply (reminder sent, sequence). */
export async function writeSeedOutbox(
  tx: Tx,
  rows: SeedRows,
  now: Date,
  appUrl: string,
): Promise<number> {
  const tenantId = rows.tenant.id!;
  const items = planOutbox(rows.bookings, now);
  for (const item of items) {
    const ctx: EmailContext = {
      appUrl,
      config: { mode: "outbox" },
      now: item.at,
      sequence: item.sequence,
    };
    if (item.kind === "confirmed") {
      // The confirmation only: the seed doesn't fill the outbox with the business's notices.
      await writeBookedEmails(tx, tenantId, item.bookingId, ctx, { notice: false });
    } else if (item.kind === "canceled") {
      await writeCanceledEmail(tx, tenantId, item.bookingId, ctx);
    } else {
      await writeReminderEmail(tx, tenantId, item.bookingId, ctx);
    }
  }
  for (const item of items.filter((i) => i.kind === "reminder")) {
    await tx
      .update(bookings)
      .set({ reminderSentAt: item.at })
      .where(eq(bookings.id, item.bookingId));
  }
  // Every canceled booking had its CANCEL sent, after the confirmation's REQUEST.
  await tx.update(bookings).set({ icsSequence: 1 }).where(eq(bookings.status, "canceled"));
  return items.length;
}
