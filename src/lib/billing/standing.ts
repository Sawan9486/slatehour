// What a business's plan allows its public booking pages, read inside withTenant: whether it may
// take deposits (F16.1: Starter can't, whatever its services say), and whether online booking is
// paused because the plan has gone unpaid for 7 days (F16.10).

import { eq } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { tenants } from "@/lib/db/schema";
import { limitsFor } from "@/lib/dashboard/plans";
import { pastDue, type PastDue } from "./past-due";

export type Standing = { deposits: boolean; pastDue: PastDue; paused: boolean };

export async function billingStanding(tx: Tx, tenantId: string, now: Date): Promise<Standing> {
  const [t] = await tx
    .select({
      plan: tenants.plan,
      subscriptionStatus: tenants.subscriptionStatus,
      pastDueSince: tenants.pastDueSince,
    })
    .from(tenants)
    .where(eq(tenants.id, tenantId));
  if (!t) return { deposits: false, pastDue: { state: "ok" }, paused: false };
  const due = pastDue(t, now);
  return { deposits: limitsFor(t.plan).deposits, pastDue: due, paused: due.state === "paused" };
}

/** The deposit this business can really take for a service. */
export const depositOn = (standing: Pick<Standing, "deposits">, depositCents: number) =>
  standing.deposits ? depositCents : 0;
