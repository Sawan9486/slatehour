// What the manage pages need for one token: the booking as its client sees it, and the
// business's zone and cancellation window. Null for a token that doesn't open a booking here.

import { eq } from "drizzle-orm";
import { withTenant } from "@/lib/db";
import { tenants } from "@/lib/db/schema";
import { bookingByTokenHash, type BookingView } from "./booking-view";
import { tokenHashFromUrl } from "./manage-token";

export type ManageData = { booking: BookingView; windowHours: number; timezone: string };

export async function loadManage(
  tenantId: string,
  token: string,
  now: Date,
): Promise<ManageData | null> {
  const hash = tokenHashFromUrl(token);
  if (!hash) return null;
  return withTenant(tenantId, async (tx) => {
    const booking = await bookingByTokenHash(tx, hash, now);
    if (!booking) return null;
    const [settings] = await tx
      .select({ windowHours: tenants.cancellationWindowHours, timezone: tenants.timezone })
      .from(tenants)
      .where(eq(tenants.id, tenantId));
    return settings ? { booking, ...settings } : null;
  });
}
