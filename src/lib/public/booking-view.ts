// One booking as its client sees it, found by its manage token inside withTenant. The slug in
// the path picked the tenant, so another tenant's token simply isn't found here (row security).
// Tokens stop working 30 days after the appointment ends (PRD F8.6).

import { and, eq } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { bookings, clients, services, staff } from "@/lib/db/schema";
import type { BookingStatus, DepositStatus } from "@/lib/db/values";

import { TOKEN_DAYS_AFTER } from "@/lib/booking/manage";

export type BookingView = {
  id: string;
  status: BookingStatus;
  startAt: Date;
  endAt: Date;
  serviceId: string;
  serviceName: string;
  durationMin: number;
  staffId: string;
  staffName: string;
  priceCents: number;
  depositCents: number;
  depositStatus: DepositStatus;
  clientTimezone: string | null;
  clientFirstName: string;
  icsSequence: number;
};

/** A manage token's shape: 32 bytes in base64url. Anything else is never looked up. */
export const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

export async function bookingByTokenHash(
  tx: Tx,
  tokenHash: Buffer,
  now: Date,
  bookingId?: string,
): Promise<BookingView | null> {
  const [row] = await tx
    .select({
      id: bookings.id,
      status: bookings.status,
      startAt: bookings.startAt,
      endAt: bookings.endAt,
      serviceId: bookings.serviceId,
      serviceName: services.name,
      durationMin: services.durationMin,
      staffId: bookings.staffId,
      staffName: staff.displayName,
      priceCents: bookings.priceCents,
      depositCents: bookings.depositCents,
      depositStatus: bookings.depositStatus,
      clientTimezone: bookings.clientTimezone,
      clientFirstName: clients.firstName,
      icsSequence: bookings.icsSequence,
    })
    .from(bookings)
    .innerJoin(services, eq(services.id, bookings.serviceId))
    .innerJoin(staff, eq(staff.id, bookings.staffId))
    .innerJoin(clients, eq(clients.id, bookings.clientId))
    .where(
      and(
        eq(bookings.manageTokenHash, tokenHash),
        bookingId ? eq(bookings.id, bookingId) : undefined,
      ),
    );
  if (!row) return null;
  if (now.getTime() > row.endAt.getTime() + TOKEN_DAYS_AFTER * 86_400_000) return null;
  return {
    ...row,
    status: row.status as BookingStatus,
    depositStatus: row.depositStatus as DepositStatus,
  };
}
