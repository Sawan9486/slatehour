// Subscription webhooks (PRD F16.7 to F16.9; ARCHITECTURE section 6). The only code that changes
// tenants.plan and subscription_status. Called by the webhook inside its withTenant transaction,
// after the signature, the Slatehour marker and the event ID have been checked.
//
// Razorpay promises neither order nor single delivery, and several events can share a second
// (activated and charged usually do). So what counts is the subscription's own status in the
// event, not the event's name: an event older than the last one applied to that subscription
// changes nothing, and a subscription that has ended never comes back.

import { and, eq, inArray, lt } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { billingSubscriptions, tenants } from "@/lib/db/schema";
import {
  RAZORPAY_SUBSCRIPTION_STATUSES,
  type PaidPlan,
  type RazorpaySubscriptionStatus,
} from "@/lib/db/values";
import type { SubscriptionInfo } from "@/lib/payments/billing-provider";
import { planForPlanId } from "./config";
import { ENDED, type BillingDeps } from "./subscribe";

export const SUBSCRIPTION_EVENTS = [
  "subscription.activated",
  "subscription.charged",
  "subscription.updated",
  "subscription.pending",
  "subscription.halted",
  "subscription.cancelled",
  "subscription.completed",
] as const;
export type SubscriptionEvent = (typeof SUBSCRIPTION_EVENTS)[number];

const ended = (status: string) => (ENDED as readonly string[]).includes(status);
const known = (status: string): status is RazorpaySubscriptionStatus =>
  (RAZORPAY_SUBSCRIPTION_STATUSES as readonly string[]).includes(status);

export type SubscriptionOutcome = {
  result: string;
  /** The event was for a subscription this business started. */
  matched: boolean;
};

export async function applySubscriptionEvent(
  tx: Tx,
  input: {
    tenantId: string;
    subscription: SubscriptionInfo;
    eventAt: Date;
    config: BillingDeps["config"];
    now: Date;
  },
): Promise<SubscriptionOutcome> {
  const { subscription: sub, eventAt, now } = input;
  // The business's row first, so two of its events never work side by side.
  const [tenant] = await tx
    .select({ currentId: tenants.billingSubscriptionId, pastDueSince: tenants.pastDueSince })
    .from(tenants)
    .where(eq(tenants.id, input.tenantId))
    .for("update");
  const [row] = await tx
    .select()
    .from(billingSubscriptions)
    .where(eq(billingSubscriptions.id, sub.id));
  if (!tenant || !row) return { result: "no matching subscription", matched: false };
  if (!known(sub.status)) return { result: "unknown status, nothing changed", matched: true };
  if (row.eventAt && eventAt < row.eventAt) {
    return { result: "older event, nothing changed", matched: true };
  }
  if (ended(row.status) && !ended(sub.status)) {
    return { result: "already ended, nothing changed", matched: true };
  }

  // A change of plan arrives as the subscription's new plan_id (F16.4).
  const plan: PaidPlan = planForPlanId(input.config, sub.planId) ?? (row.plan as PaidPlan);
  await tx
    .update(billingSubscriptions)
    .set({
      status: sub.status,
      plan,
      currentEnd: sub.currentEnd ?? row.currentEnd,
      chargeAt: sub.chargeAt,
      // The waiting downgrade has happened, or was withdrawn, once Razorpay has none waiting.
      scheduledPlan: sub.hasScheduledChanges ? row.scheduledPlan : null,
      eventAt,
    })
    .where(eq(billingSubscriptions.id, row.id));

  if (tenant.currentId !== row.id) {
    // Not the current one. It takes over when it is active and newer than the current one: the
    // first subscription, or a replacement. Anything else (the replaced one's last events) is
    // recorded above and changes nothing for the business.
    if (sub.status !== "active") return { result: "not the current subscription", matched: true };
    const [current] = tenant.currentId
      ? await tx
          .select({
            status: billingSubscriptions.status,
            createdAt: billingSubscriptions.createdAt,
          })
          .from(billingSubscriptions)
          .where(eq(billingSubscriptions.id, tenant.currentId))
      : [];
    if (current && !ended(current.status) && current.createdAt >= row.createdAt) {
      return { result: "not the current subscription", matched: true };
    }
  }

  const change =
    sub.status === "active"
      ? { plan, subscriptionStatus: "active", pastDueSince: null }
      : sub.status === "pending" || sub.status === "halted"
        ? { subscriptionStatus: "past_due", pastDueSince: tenant.pastDueSince ?? eventAt }
        : ended(sub.status)
          ? { plan: "starter", subscriptionStatus: "canceled", pastDueSince: null }
          : null;
  if (!change) return { result: `${sub.status}, nothing changed`, matched: true };
  await tx
    .update(tenants)
    .set({ ...change, billingSubscriptionId: row.id, billingEventAt: eventAt, updatedAt: now })
    .where(eq(tenants.id, input.tenantId));
  return { result: `${change.subscriptionStatus}, ${change.plan ?? plan}`, matched: true };
}

/**
 * Cancels, at Razorpay, every paid-for subscription of this business that is no longer the
 * current one (F16.4: the old one goes when the new one is active). Runs after a webhook's
 * commit, never inside it. Safe to repeat: a failure is logged and tried again after the
 * business's next subscription event.
 */
export async function cancelReplaced(
  deps: Pick<BillingDeps, "billing" | "withTenant">,
  tenantId: string,
): Promise<number> {
  const surplus = await deps.withTenant(tenantId, async (tx) => {
    const [tenant] = await tx
      .select({ currentId: tenants.billingSubscriptionId, status: tenants.subscriptionStatus })
      .from(tenants)
      .where(eq(tenants.id, tenantId));
    // Only while the current one is live: never leave a business with nothing.
    if (!tenant?.currentId || tenant.status !== "active") return [];
    const [current] = await tx
      .select({ createdAt: billingSubscriptions.createdAt })
      .from(billingSubscriptions)
      .where(eq(billingSubscriptions.id, tenant.currentId));
    if (!current) return [];
    return tx
      .select({ id: billingSubscriptions.id })
      .from(billingSubscriptions)
      .where(
        and(
          // Older only: a newer one is a replacement on its way to taking over.
          lt(billingSubscriptions.createdAt, current.createdAt),
          inArray(billingSubscriptions.status, ["authenticated", "active", "pending", "halted"]),
        ),
      );
  });
  let canceled = 0;
  for (const { id } of surplus) {
    const r = await deps.billing.cancel(id, false);
    if (!r.ok) {
      console.error(`Billing: canceling a replaced subscription failed: ${r.error.code}.`);
      continue;
    }
    canceled += 1;
    // Its own cancelled webhook says the same; noting it now stops a second request.
    if (known(r.value.status)) {
      const status = r.value.status;
      await deps.withTenant(tenantId, (tx) =>
        tx.update(billingSubscriptions).set({ status }).where(eq(billingSubscriptions.id, id)),
      );
    }
  }
  return canceled;
}
