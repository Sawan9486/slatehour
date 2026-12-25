// What a client may do from the manage link (PRD F8.3): reschedule or cancel until
// start_at - cancellation_window_hours; after that, the page explains the policy and shows the
// phone number. Pure: `now` is a parameter.

import type { BookingStatus } from "@/lib/db/values";

export type SelfService =
  | { allowed: true; until: Date }
  | { allowed: false; reason: "outside_window"; until: Date }
  | { allowed: false; reason: "past" | "canceled" | "not_active" };

export function selfServiceUntil(start: Date, windowHours: number): Date {
  return new Date(start.getTime() - windowHours * 3_600_000);
}

export function selfService(
  booking: { status: BookingStatus; startAt: Date },
  windowHours: number,
  now: Date,
): SelfService {
  if (booking.status === "canceled") return { allowed: false, reason: "canceled" };
  if (booking.startAt.getTime() <= now.getTime()) return { allowed: false, reason: "past" };
  // A hold waiting for payment is managed from the pay page; finished and expired
  // bookings can't change.
  if (booking.status !== "confirmed") return { allowed: false, reason: "not_active" };
  const until = selfServiceUntil(booking.startAt, windowHours);
  if (now.getTime() >= until.getTime()) return { allowed: false, reason: "outside_window", until };
  return { allowed: true, until };
}
