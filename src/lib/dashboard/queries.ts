// Small reads for the dashboard chrome, inside the page's withTenant transaction.
import { and, count, eq, gte, inArray } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { bookings, emailLog, tenants } from "@/lib/db/schema";
import { localDateOf, startOfLocalDay } from "@/lib/dates";

export type TenantFacts = {
  id: string;
  slug: string;
  name: string;
  timezone: string;
  plan: string;
  window: number;
  subscriptionStatus: string;
  pastDueSince: Date | null;
};

export async function tenantFacts(tx: Tx, tenantId: string): Promise<TenantFacts> {
  const [t] = await tx
    .select({
      id: tenants.id,
      slug: tenants.slug,
      name: tenants.name,
      timezone: tenants.timezone,
      plan: tenants.plan,
      window: tenants.cancellationWindowHours,
      subscriptionStatus: tenants.subscriptionStatus,
      pastDueSince: tenants.pastDueSince,
    })
    .from(tenants)
    .where(eq(tenants.id, tenantId));
  if (!t) throw new Error("Tenant not found inside its own transaction.");
  return t;
}

/** Emails written today (the tenant's day) for the rail's outbox count; staff count their own. */
export async function outboxToday(
  tx: Tx,
  zone: string,
  now: Date,
  staffId: string | null,
): Promise<number> {
  const since = startOfLocalDay(localDateOf(now, zone), zone);
  const own = staffId
    ? inArray(
        emailLog.bookingId,
        tx.select({ id: bookings.id }).from(bookings).where(eq(bookings.staffId, staffId)),
      )
    : undefined;
  const [row] = await tx
    .select({ n: count() })
    .from(emailLog)
    .where(and(gte(emailLog.createdAt, since), own));
  return row?.n ?? 0;
}
