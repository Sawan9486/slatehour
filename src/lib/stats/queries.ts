// Stats numbers for a period (PRD F15.2, F15.4), read inside withTenant. Everything is counted by
// the appointment's own date in the business's zone, so a period holds the same bookings however
// late they were made or changed. The "How these are counted" note on the page says the same.

import { and, asc, desc, eq, gte, lt, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { bookings, services, staff } from "@/lib/db/schema";
import { addDays, startOfLocalDay, type LocalDate } from "@/lib/dates";

/** Statuses the bookings figure counts: everything that happened or is still to happen. */
const COUNTED = sql`${bookings.status} in ('confirmed', 'completed', 'no_show')`;
const COMPLETED = sql`${bookings.status} = 'completed'`;
/** A deposit that was taken, whatever happened next (kept, forfeited, refunded or refund owed). */
const DEPOSIT_TAKEN = sql`${bookings.depositStatus} in ('paid', 'forfeited', 'refunded', 'refund_due')`;

export type Totals = {
  bookings: number;
  completed: number;
  noShows: number;
  cancellations: number;
  revenueCents: number;
  depositsPaidCents: number;
  depositsRefundedCents: number;
  /** Paid minus refunded. */
  depositsNetCents: number;
  /** No-shows over completed plus no-shows; null when neither happened. */
  noShowRate: number | null;
};

export type Breakdown = {
  id: string;
  name: string;
  bookings: number;
  completed: number;
  revenueCents: number;
};

export type PeriodStats = {
  totals: Totals;
  perDay: { date: LocalDate; bookings: number }[];
  byService: Breakdown[];
  byStaff: Breakdown[];
};

const n = (v: unknown) => Number(v ?? 0);

function inRange(zone: string, from: LocalDate, to: LocalDate) {
  return and(
    gte(bookings.startAt, startOfLocalDay(from, zone)),
    lt(bookings.startAt, startOfLocalDay(addDays(to, 1), zone)),
  );
}

export async function periodTotals(
  tx: Tx,
  input: { zone: string; from: LocalDate; to: LocalDate },
): Promise<Totals> {
  const [r] = await tx
    .select({
      bookings: sql<number>`count(*) filter (where ${COUNTED})`,
      completed: sql<number>`count(*) filter (where ${COMPLETED})`,
      noShows: sql<number>`count(*) filter (where ${bookings.status} = 'no_show')`,
      cancellations: sql<number>`count(*) filter (where ${bookings.status} = 'canceled')`,
      revenueCents: sql<number>`coalesce(sum(${bookings.priceCents}) filter (where ${COMPLETED}), 0)`,
      depositsPaidCents: sql<number>`coalesce(sum(${bookings.depositCents}) filter (where ${DEPOSIT_TAKEN}), 0)`,
      depositsRefundedCents: sql<number>`coalesce(sum(${bookings.depositCents}) filter (where ${bookings.depositStatus} = 'refunded'), 0)`,
    })
    .from(bookings)
    .where(inRange(input.zone, input.from, input.to));
  const completed = n(r?.completed);
  const noShows = n(r?.noShows);
  const paid = n(r?.depositsPaidCents);
  const refunded = n(r?.depositsRefundedCents);
  return {
    bookings: n(r?.bookings),
    completed,
    noShows,
    cancellations: n(r?.cancellations),
    revenueCents: n(r?.revenueCents),
    depositsPaidCents: paid,
    depositsRefundedCents: refunded,
    depositsNetCents: paid - refunded,
    noShowRate: completed + noShows === 0 ? null : noShows / (completed + noShows),
  };
}

export async function periodStats(
  tx: Tx,
  input: { zone: string; from: LocalDate; to: LocalDate },
): Promise<PeriodStats> {
  const range = inRange(input.zone, input.from, input.to);
  const localDay = sql<string>`to_char(${bookings.startAt} at time zone ${input.zone}, 'YYYY-MM-DD')`;
  const days = await tx
    .select({ date: localDay, bookings: sql<number>`count(*)` })
    .from(bookings)
    .where(and(range, COUNTED))
    // By position: the zone is a separate parameter in each place, so Postgres would see two expressions.
    .groupBy(sql`1`);
  const counts = new Map(days.map((r) => [r.date, n(r.bookings)]));
  const perDay: PeriodStats["perDay"] = [];
  for (let d = input.from; d <= input.to; d = addDays(d, 1))
    perDay.push({ date: d, bookings: counts.get(d) ?? 0 });

  const measures = {
    bookings: sql<number>`count(*) filter (where ${COUNTED})`,
    completed: sql<number>`count(*) filter (where ${COMPLETED})`,
    revenueCents: sql<number>`coalesce(sum(${bookings.priceCents}) filter (where ${COMPLETED}), 0)`,
  };
  const byService = await tx
    .select({ id: services.id, name: services.name, ...measures })
    .from(bookings)
    .innerJoin(services, eq(services.id, bookings.serviceId))
    .where(range)
    .groupBy(services.id, services.name)
    .orderBy(desc(measures.revenueCents), asc(services.name));
  const byStaff = await tx
    .select({ id: staff.id, name: staff.displayName, ...measures })
    .from(bookings)
    .innerJoin(staff, eq(staff.id, bookings.staffId))
    .where(range)
    .groupBy(staff.id, staff.displayName)
    .orderBy(desc(measures.revenueCents), asc(staff.displayName));
  const tidy = (rows: typeof byService): Breakdown[] =>
    rows
      .map((r) => ({
        id: r.id,
        name: r.name,
        bookings: n(r.bookings),
        completed: n(r.completed),
        revenueCents: n(r.revenueCents),
      }))
      .filter((r) => r.bookings > 0 || r.revenueCents > 0);

  return {
    totals: await periodTotals(tx, input),
    perDay,
    byService: tidy(byService),
    byStaff: tidy(byStaff),
  };
}
