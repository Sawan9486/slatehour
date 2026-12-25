// Fixed-window counters in rate_limits (no tenant_id, no row security): one row per key and
// window, bumped with a single upsert so parallel requests can't both slip under the limit.
// Keys never hold a raw IP address: it is hashed first.

import { createHash } from "node:crypto";
import { and, eq, lt, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { rateLimits } from "@/lib/db/schema";

export type Limit = { name: string; max: number; windowMs: number };

/** Public booking submissions: 10 an hour per client address. */
export const BOOKING_LIMIT: Limit = { name: "book", max: 10, windowMs: 60 * 60_000 };

/**
 * In the demo anyone can be the owner, so what an owner can start without end has a limit too:
 * bookings made from the dashboard, and subscriptions, each of which is made at Razorpay.
 */
export const DESK_BOOKING_LIMIT: Limit = { name: "desk", max: 60, windowMs: 60 * 60_000 };
export const SUBSCRIBE_LIMIT: Limit = { name: "subscribe", max: 10, windowMs: 60 * 60_000 };

/** The key for a limit and an address; null (unknown address) shares one strict bucket. */
export function ipKey(limit: Limit, ip: string | null): string {
  const who = ip
    ? createHash("sha256").update(`slatehour-ip:${ip}`).digest("base64url")
    : "unknown";
  return `${limit.name}:${who}`;
}

export function windowStart(now: Date, windowMs: number): Date {
  return new Date(Math.floor(now.getTime() / windowMs) * windowMs);
}

/** Counts one attempt; true while the count in this window is within the limit. */
export async function hitLimit(tx: Tx, limit: Limit, key: string, now: Date): Promise<boolean> {
  const start = windowStart(now, limit.windowMs);
  // Earlier windows for this key are done with.
  await tx
    .delete(rateLimits)
    .where(and(eq(rateLimits.key, key), lt(rateLimits.windowStart, start)));
  const [row] = await tx
    .insert(rateLimits)
    .values({ key, windowStart: start, count: 1 })
    .onConflictDoUpdate({
      target: [rateLimits.key, rateLimits.windowStart],
      set: { count: sql`${rateLimits.count} + 1` },
    })
    .returning({ count: rateLimits.count });
  return row!.count <= limit.max;
}
