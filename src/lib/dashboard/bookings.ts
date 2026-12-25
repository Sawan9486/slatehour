// The bookings table and a booking's full record (PRD F14.1, F14.2, F25), read inside withTenant.
// Staff see their own bookings only (F12.3): their scope is passed as `onlyStaffId`.

import { and, asc, desc, eq, gte, ilike, lt, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { bookingEvents, bookings, clients, emailLog, services, staff } from "@/lib/db/schema";
import { addDays, localDateOf, startOfLocalDay, type LocalDate } from "@/lib/dates";
import {
  BOOKING_STATUSES,
  type Actor,
  type BookingStatus,
  type DepositStatus,
  type EmailKind,
} from "@/lib/db/values";
import { likePattern } from "@/lib/outbox/queries";

export const BOOKINGS_PAGE_SIZE = 25;

export type BookingFilter = {
  /** First and last local day, inclusive. Null is open-ended. */
  from: LocalDate | null;
  to: LocalDate | null;
  status: BookingStatus | null;
  staffId: string | null;
  q: string | null;
  page: number;
};

const DATE = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((d) => {
    const t = Date.parse(`${d}T12:00:00Z`);
    return !Number.isNaN(t) && new Date(t).toISOString().startsWith(d);
  });
const UUID = z.uuid();
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/**
 * Reads the filters from the query string. With no `from` at all the list starts today (what is
 * coming up); an empty `from` (the field cleared) means no lower bound. Anything malformed is
 * dropped rather than refused: these are a person's own filters, not data.
 */
export function parseBookingFilter(
  params: Record<string, string | string[] | undefined>,
  today: LocalDate,
): BookingFilter {
  const rawFrom = one(params.from);
  const date = (v: string | undefined) => (v && DATE.safeParse(v).success ? v : null);
  const status = BOOKING_STATUSES.find((s) => s === one(params.status)) ?? null;
  const staffId = one(params.staff);
  const q = one(params.q)?.trim().slice(0, 100) || null;
  const page = Math.max(1, Math.trunc(Number(one(params.page) ?? "1")) || 1);
  return {
    from: rawFrom === undefined ? today : date(rawFrom),
    to: date(one(params.to)),
    status,
    staffId: staffId && UUID.safeParse(staffId).success ? staffId : null,
    q,
    page,
  };
}

export type BookingRow = {
  id: string;
  startIso: string;
  endIso: string;
  client: string;
  email: string;
  service: string;
  staffName: string;
  status: BookingStatus;
  deposit: DepositStatus;
  depositCents: number;
};

const rowColumns = {
  id: bookings.id,
  startAt: bookings.startAt,
  endAt: bookings.endAt,
  firstName: clients.firstName,
  lastName: clients.lastName,
  email: clients.email,
  service: services.name,
  staffName: staff.displayName,
  status: bookings.status,
  deposit: bookings.depositStatus,
  depositCents: bookings.depositCents,
};

type RawRow = {
  id: string;
  startAt: Date;
  endAt: Date;
  firstName: string;
  lastName: string;
  email: string;
  service: string;
  staffName: string;
  status: string;
  deposit: string;
  depositCents: number;
};

const asRow = (r: RawRow): BookingRow => ({
  id: r.id,
  startIso: r.startAt.toISOString(),
  endIso: r.endAt.toISOString(),
  client: `${r.firstName} ${r.lastName}`,
  email: r.email,
  service: r.service,
  staffName: r.staffName,
  status: r.status as BookingStatus,
  deposit: r.deposit as DepositStatus,
  depositCents: r.depositCents,
});

/**
 * One page of bookings and how many match. Oldest first when the list has a start (the usual
 * "from today" view reads like a diary); newest first when it is open at the start, so the most
 * recent past bookings come before last year's.
 */
export async function bookingsPage(
  tx: Tx,
  input: { filter: BookingFilter; zone: string; onlyStaffId: string | null },
): Promise<{ rows: BookingRow[]; total: number; page: number; pages: number }> {
  const { filter, zone } = input;
  const q = filter.q;
  const staffId = input.onlyStaffId ?? filter.staffId;
  const where: SQL | undefined = and(
    filter.from ? gte(bookings.startAt, startOfLocalDay(filter.from, zone)) : undefined,
    filter.to ? lt(bookings.startAt, startOfLocalDay(addDays(filter.to, 1), zone)) : undefined,
    filter.status ? eq(bookings.status, filter.status) : undefined,
    staffId ? eq(bookings.staffId, staffId) : undefined,
    q
      ? or(
          ilike(sql`${clients.firstName} || ' ' || ${clients.lastName}`, likePattern(q)),
          ilike(clients.email, likePattern(q)),
        )
      : undefined,
  );
  const [count] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(bookings)
    .innerJoin(clients, eq(clients.id, bookings.clientId))
    .where(where);
  const total = count?.n ?? 0;
  const pages = Math.max(1, Math.ceil(total / BOOKINGS_PAGE_SIZE));
  const page = Math.min(filter.page, pages);
  const order = filter.from
    ? [asc(bookings.startAt), asc(bookings.id)]
    : [desc(bookings.startAt), desc(bookings.id)];
  const rows = await tx
    .select(rowColumns)
    .from(bookings)
    .innerJoin(clients, eq(clients.id, bookings.clientId))
    .innerJoin(services, eq(services.id, bookings.serviceId))
    .innerJoin(staff, eq(staff.id, bookings.staffId))
    .where(where)
    .orderBy(...order)
    .limit(BOOKINGS_PAGE_SIZE)
    .offset((page - 1) * BOOKINGS_PAGE_SIZE);
  return { rows: rows.map(asRow), total, page, pages };
}

export type HistoryEntry =
  | { kind: "event"; at: string; actor: Actor; type: string; data: Record<string, unknown> }
  | { kind: "email"; at: string; emailId: string; emailKind: EmailKind; toName: string };

export type BookingRecord = BookingRow & {
  staffId: string;
  clientId: string;
  phone: string | null;
  priceCents: number;
  note: string | null;
  source: "public" | "dashboard";
  clientTimezone: string | null;
  paymentId: string | null;
  refundId: string | null;
  canceledAt: string | null;
  canceledBy: Actor | null;
  createdAt: string;
  bufferBeforeMin: number;
  bufferAfterMin: number;
  history: HistoryEntry[];
};

/** A booking's full record with its history, oldest first; null if it isn't in scope. */
export async function bookingRecord(
  tx: Tx,
  input: { id: string; onlyStaffId: string | null },
): Promise<BookingRecord | null> {
  const [r] = await tx
    .select({
      ...rowColumns,
      staffId: bookings.staffId,
      clientId: bookings.clientId,
      phone: clients.phone,
      priceCents: bookings.priceCents,
      note: bookings.clientNote,
      source: bookings.source,
      clientTimezone: bookings.clientTimezone,
      paymentId: bookings.paymentId,
      refundId: bookings.refundId,
      canceledAt: bookings.canceledAt,
      canceledBy: bookings.canceledBy,
      createdAt: bookings.createdAt,
      bufferBeforeMin: bookings.bufferBeforeMin,
      bufferAfterMin: bookings.bufferAfterMin,
    })
    .from(bookings)
    .innerJoin(clients, eq(clients.id, bookings.clientId))
    .innerJoin(services, eq(services.id, bookings.serviceId))
    .innerJoin(staff, eq(staff.id, bookings.staffId))
    .where(
      and(
        eq(bookings.id, input.id),
        input.onlyStaffId ? eq(bookings.staffId, input.onlyStaffId) : undefined,
      ),
    );
  if (!r) return null;

  const events = await tx
    .select({
      at: bookingEvents.createdAt,
      actor: bookingEvents.actor,
      type: bookingEvents.type,
      data: bookingEvents.data,
      id: bookingEvents.id,
    })
    .from(bookingEvents)
    .where(eq(bookingEvents.bookingId, r.id))
    .orderBy(asc(bookingEvents.createdAt), asc(bookingEvents.id));
  const emails = await tx
    .select({
      at: emailLog.createdAt,
      id: emailLog.id,
      kind: emailLog.kind,
      toName: emailLog.toName,
    })
    .from(emailLog)
    .where(eq(emailLog.bookingId, r.id))
    .orderBy(asc(emailLog.createdAt), asc(emailLog.id));

  const history = mergeHistory(
    events.map((e) => ({
      kind: "event" as const,
      at: e.at.toISOString(),
      actor: e.actor as Actor,
      type: e.type,
      data: e.data,
    })),
    emails.map((e) => ({
      kind: "email" as const,
      at: e.at.toISOString(),
      emailId: e.id,
      emailKind: e.kind as EmailKind,
      toName: e.toName,
    })),
  );

  return {
    ...asRow(r),
    staffId: r.staffId,
    clientId: r.clientId,
    phone: r.phone,
    priceCents: r.priceCents,
    note: r.note,
    source: r.source as "public" | "dashboard",
    clientTimezone: r.clientTimezone,
    paymentId: r.paymentId,
    refundId: r.refundId,
    canceledAt: r.canceledAt?.toISOString() ?? null,
    canceledBy: (r.canceledBy as Actor | null) ?? null,
    createdAt: r.createdAt.toISOString(),
    bufferBeforeMin: r.bufferBeforeMin,
    bufferAfterMin: r.bufferAfterMin,
    history,
  };
}

/**
 * Events and emails in one time order. An email written in the same transaction as its event
 * has the same timestamp, so on a tie the event comes first: "Canceled", then "Email: Canceled".
 */
export function mergeHistory(events: HistoryEntry[], emails: HistoryEntry[]): HistoryEntry[] {
  return [...events, ...emails].sort((a, b) => {
    if (a.at !== b.at) return a.at < b.at ? -1 : 1;
    if (a.kind !== b.kind) return a.kind === "event" ? -1 : 1;
    return 0;
  });
}

/** Today's date in the zone, for the default filter. */
export const todayIn = (zone: string, now: Date) => localDateOf(now, zone);
