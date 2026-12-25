// Find my booking (PRD F21). Whoever types an address learns nothing about it: the answer is the
// same sentence whether it has bookings, none, or was never seen. To make the time the same too,
// nothing about bookings is looked up before the answer: the request only counts against two
// limits, and the search and the email come after the response has gone.
//
// The limits count every request the same way, bookings or not, so reaching one says nothing
// either. Keys are hashed: rate_limits never holds an address.

import { createHash } from "node:crypto";
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { bookings, clients } from "@/lib/db/schema";
import { ACTIVE_BOOKING_STATUSES } from "@/lib/db/values";
import { writeManageLinksEmail, type EmailContext } from "@/lib/email/booking-emails";
import type { WrittenEmail } from "@/lib/email/send";
import { hitLimit, ipKey, type Limit } from "@/lib/rate-limit";

export const FIND_BY_EMAIL: Limit = { name: "find", max: 3, windowMs: 60 * 60_000 };
export const FIND_BY_IP: Limit = { name: "find-ip", max: 20, windowMs: 60 * 60_000 };
/** The most bookings one email lists. */
const MOST = 10;

const address = z.string().trim().toLowerCase().max(254).pipe(z.email());

export type FindAnswer = "sent" | "invalid" | "limited";

/** Per business and address, so one business's requests say nothing about another's. */
function emailKey(tenantId: string, email: string): string {
  const who = createHash("sha256")
    .update(`slatehour-find:${tenantId}:${email}`)
    .digest("base64url");
  return `${FIND_BY_EMAIL.name}:${who}`;
}

export type FindDeps = {
  withTenant: <T>(tenantId: string, fn: (tx: Tx) => Promise<T>) => Promise<T>;
  email: Pick<EmailContext, "appUrl" | "config">;
  deliver: (tenantId: string, written: WrittenEmail[]) => Promise<void>;
};

/** The answer to show, and the work to do once it has been sent. */
export async function askForLinks(
  deps: FindDeps,
  input: { tenantId: string; email: unknown; ip: string | null; now: Date },
): Promise<{ answer: FindAnswer; after?: () => Promise<void> }> {
  const parsed = address.safeParse(input.email);
  if (!parsed.success) return { answer: "invalid" };
  const email = parsed.data;
  const { tenantId, now } = input;
  const allowed = await deps.withTenant(tenantId, async (tx) => {
    // Both are counted every time, whichever refuses.
    const byIp = await hitLimit(tx, FIND_BY_IP, ipKey(FIND_BY_IP, input.ip), now);
    const byEmail = await hitLimit(tx, FIND_BY_EMAIL, emailKey(tenantId, email), now);
    return byIp && byEmail;
  });
  if (!allowed) return { answer: "limited" };
  return {
    answer: "sent",
    after: async () => {
      const written = await deps.withTenant(tenantId, (tx) =>
        sendLinks(tx, tenantId, email, { ...deps.email, now }),
      );
      if (written) await deps.deliver(tenantId, [written]);
    },
  };
}

/** One email listing this address's upcoming bookings here, or nothing when it has none. */
async function sendLinks(
  tx: Tx,
  tenantId: string,
  email: string,
  ctx: EmailContext,
): Promise<WrittenEmail | null> {
  const upcoming = await tx
    .select({ id: bookings.id })
    .from(bookings)
    .innerJoin(clients, eq(clients.id, bookings.clientId))
    .where(
      and(
        sql`${clients.email} = ${email}`,
        inArray(bookings.status, [...ACTIVE_BOOKING_STATUSES]),
        gt(bookings.startAt, ctx.now),
      ),
    )
    .orderBy(asc(bookings.startAt))
    .limit(MOST);
  if (upcoming.length === 0) return null;
  return writeManageLinksEmail(
    tx,
    tenantId,
    upcoming.map((b) => b.id),
    ctx,
  );
}
