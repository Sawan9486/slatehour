// The clients list and a client's record (PRD F14.3), read inside withTenant. Clients are unique
// per tenant by email, case ignored (F14.4): the column is citext with a unique key.
//
// Staff see the clients who have booked with them, and only their own bookings count: their
// visits, their no-shows, their history. The owner sees everyone and everything.

import { and, asc, desc, eq, exists, ilike, or, sql, type SQL } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { bookings, clients, services, staff } from "@/lib/db/schema";
import type { BookingStatus, DepositStatus } from "@/lib/db/values";
import { likePattern } from "@/lib/outbox/queries";

export const CLIENTS_PAGE_SIZE = 25;

export type ClientRow = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  visits: number;
  /** The last completed visit's start, or null. */
  lastVisitIso: string | null;
  noShows: number;
};

/**
 * Visits, last visit and no-shows for a client, over the bookings the viewer may see. Columns are
 * written with their table names: in a one-table query Drizzle leaves them bare, and a bare "id"
 * inside the subquery would mean the booking's.
 */
function tallies(onlyStaffId: string | null) {
  const own = onlyStaffId ? sql` and b.staff_id = ${onlyStaffId}` : sql``;
  const of = (status: string) =>
    sql`from ${bookings} b where b.client_id = ${sql.raw(`"clients"."id"`)} and b.status = ${status}${own}`;
  return {
    visits: sql<number>`(select count(*)::int ${of("completed")})`,
    lastVisit: sql<Date | null>`(select max(b.start_at) ${of("completed")})`,
    noShows: sql<number>`(select count(*)::int ${of("no_show")})`,
  };
}

/** Staff: only clients with at least one booking with them. */
function visibleTo(tx: Tx, onlyStaffId: string | null): SQL | undefined {
  if (!onlyStaffId) return undefined;
  return exists(
    tx
      .select({ one: sql`1` })
      .from(bookings)
      .where(and(eq(bookings.clientId, clients.id), eq(bookings.staffId, onlyStaffId))),
  );
}

/** "(512) 555-0128" and "555 0128" find +15125550128: compared by digits, three or more. */
function phoneMatches(q: string) {
  const digits = q.replace(/\D/g, "");
  return /^[\d\s().+-]+$/.test(q) && digits.length >= 3
    ? ilike(clients.phone, `%${digits}%`)
    : undefined;
}

/** One page of clients by last name, and how many match the search. */
export async function clientsPage(
  tx: Tx,
  input: { q: string | null; page: number; onlyStaffId: string | null },
): Promise<{ rows: ClientRow[]; total: number; page: number; pages: number }> {
  const q = input.q?.trim().slice(0, 100) || null;
  const where = and(
    q
      ? or(
          ilike(sql`${clients.firstName} || ' ' || ${clients.lastName}`, likePattern(q)),
          ilike(clients.email, likePattern(q)),
          phoneMatches(q),
        )
      : undefined,
    visibleTo(tx, input.onlyStaffId),
  );
  const [count] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(clients)
    .where(where);
  const total = count?.n ?? 0;
  const pages = Math.max(1, Math.ceil(total / CLIENTS_PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.trunc(input.page) || 1), pages);
  const t = tallies(input.onlyStaffId);
  const rows = await tx
    .select({
      id: clients.id,
      firstName: clients.firstName,
      lastName: clients.lastName,
      email: clients.email,
      phone: clients.phone,
      visits: t.visits,
      lastVisit: t.lastVisit,
      noShows: t.noShows,
    })
    .from(clients)
    .where(where)
    .orderBy(asc(clients.lastName), asc(clients.firstName), asc(clients.id))
    .limit(CLIENTS_PAGE_SIZE)
    .offset((page - 1) * CLIENTS_PAGE_SIZE);
  return {
    rows: rows.map((r) => ({
      id: r.id,
      name: `${r.firstName} ${r.lastName}`,
      email: r.email,
      phone: r.phone,
      visits: r.visits,
      // A subquery's timestamp comes back as text, not a Date.
      lastVisitIso: r.lastVisit ? new Date(r.lastVisit).toISOString() : null,
      noShows: r.noShows,
    })),
    total,
    page,
    pages,
  };
}

export type ClientBooking = {
  id: string;
  startIso: string;
  endIso: string;
  service: string;
  staffName: string;
  status: BookingStatus;
  deposit: DepositStatus;
  priceCents: number;
};

export type ClientRecord = ClientRow & {
  notes: string | null;
  sinceIso: string;
  bookings: ClientBooking[];
};

/** A client with every booking the viewer may see, newest first; null if out of scope. */
export async function clientRecord(
  tx: Tx,
  input: { id: string; onlyStaffId: string | null },
): Promise<ClientRecord | null> {
  const t = tallies(input.onlyStaffId);
  const [c] = await tx
    .select({
      id: clients.id,
      firstName: clients.firstName,
      lastName: clients.lastName,
      email: clients.email,
      phone: clients.phone,
      notes: clients.notes,
      createdAt: clients.createdAt,
      visits: t.visits,
      lastVisit: t.lastVisit,
      noShows: t.noShows,
    })
    .from(clients)
    .where(and(eq(clients.id, input.id), visibleTo(tx, input.onlyStaffId)));
  if (!c) return null;
  const rows = await tx
    .select({
      id: bookings.id,
      startAt: bookings.startAt,
      endAt: bookings.endAt,
      service: services.name,
      staffName: staff.displayName,
      status: bookings.status,
      deposit: bookings.depositStatus,
      priceCents: bookings.priceCents,
    })
    .from(bookings)
    .innerJoin(services, eq(services.id, bookings.serviceId))
    .innerJoin(staff, eq(staff.id, bookings.staffId))
    .where(
      and(
        eq(bookings.clientId, c.id),
        input.onlyStaffId ? eq(bookings.staffId, input.onlyStaffId) : undefined,
      ),
    )
    .orderBy(desc(bookings.startAt), desc(bookings.id));
  return {
    id: c.id,
    name: `${c.firstName} ${c.lastName}`,
    email: c.email,
    phone: c.phone,
    notes: c.notes,
    sinceIso: c.createdAt.toISOString(),
    visits: c.visits,
    lastVisitIso: c.lastVisit ? new Date(c.lastVisit).toISOString() : null,
    noShows: c.noShows,
    bookings: rows.map((b) => ({
      id: b.id,
      startIso: b.startAt.toISOString(),
      endIso: b.endAt.toISOString(),
      service: b.service,
      staffName: b.staffName,
      status: b.status as BookingStatus,
      deposit: b.deposit as DepositStatus,
      priceCents: b.priceCents,
    })),
  };
}
