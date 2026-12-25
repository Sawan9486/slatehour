// Starting a subscription (PRD F16.2) and Checkout's report afterwards. Owner-only: the actions
// check the role first. Nothing here changes tenants.plan or subscription_status: only verified
// webhooks do (F16.9). A replacement (a plan change Razorpay refused, or "Pay with another card")
// is a new subscription naming the one it replaces; it becomes current, and the old one is
// canceled, only when its activation arrives by webhook.

import { and, desc, eq, gt } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { billingSubscriptions, tenants } from "@/lib/db/schema";
import type { PaidPlan } from "@/lib/db/values";
import type { BillingProvider } from "@/lib/payments/billing-provider";
import { subscriptionNotes } from "@/lib/payments/marker";
import type { BillingConfig } from "./config";

export type BillingDeps = {
  billing: BillingProvider;
  config: BillingConfig;
  withTenant: <T>(tenantId: string, fn: (tx: Tx) => Promise<T>) => Promise<T>;
  now: () => Date;
};

/** Ten years of monthly charges: the longest Razorpay will charge a subscription for. */
export const TOTAL_COUNT = 120;
/** An unpaid subscription for the same plan younger than this is offered again, not remade. */
const REUSE_MS = 30 * 60_000;
/** Razorpay statuses after which a subscription never charges again. */
export const ENDED = ["cancelled", "completed", "expired"] as const;

export type StartResult =
  | { ok: true; subscriptionId: string; keyId: string }
  | { ok: false; code: "NOT_CONFIGURED" | "SAME_PLAN" | "PROVIDER"; message: string };

/**
 * Creates a Razorpay subscription for `plan` and records it. With a live subscription already,
 * the new one is its replacement (F16.4, F16.6): decided here, never by the browser.
 */
export async function startSubscription(
  deps: BillingDeps,
  input: { tenantId: string; plan: PaidPlan },
): Promise<StartResult> {
  const planId = deps.config.planIds[input.plan];
  if (!planId) {
    return {
      ok: false,
      code: "NOT_CONFIGURED",
      message: "Billing isn't set up on this server yet.",
    };
  }
  const now = deps.now();
  const prior = await deps.withTenant(input.tenantId, async (tx) => {
    const [tenant] = await tx
      .select({ status: tenants.subscriptionStatus, currentId: tenants.billingSubscriptionId })
      .from(tenants)
      .where(eq(tenants.id, input.tenantId));
    const [row] = tenant?.currentId
      ? await tx
          .select()
          .from(billingSubscriptions)
          .where(eq(billingSubscriptions.id, tenant.currentId))
      : [];
    const [reusable] = await tx
      .select({ id: billingSubscriptions.id, replacesId: billingSubscriptions.replacesId })
      .from(billingSubscriptions)
      .where(
        and(
          eq(billingSubscriptions.plan, input.plan),
          eq(billingSubscriptions.status, "created"),
          gt(billingSubscriptions.createdAt, new Date(now.getTime() - REUSE_MS)),
        ),
      )
      .orderBy(desc(billingSubscriptions.createdAt))
      .limit(1);
    const live = row && !(ENDED as readonly string[]).includes(row.status) ? row : null;
    return { status: tenant?.status, live, reusable };
  });
  const { live } = prior;
  // Paid up on this plan and staying: a second subscription would only charge twice.
  if (live?.plan === input.plan && prior.status === "active" && !live.cancelAtPeriodEnd) {
    return {
      ok: false,
      code: "SAME_PLAN",
      message: "You're already on this plan. Reload the page.",
    };
  }
  const replacesId = live?.id ?? null;
  if (prior.reusable && prior.reusable.replacesId === replacesId) {
    return { ok: true, subscriptionId: prior.reusable.id, keyId: deps.billing.keyId };
  }

  const made = await deps.billing.createSubscription({
    planId,
    totalCount: TOTAL_COUNT,
    notes: subscriptionNotes(input.tenantId, input.plan, replacesId),
  });
  if (!made.ok) {
    console.error(`Billing: creating a subscription failed: ${made.error.code}.`);
    return {
      ok: false,
      code: "PROVIDER",
      message: "Razorpay didn't take that just now. Nothing was charged: try again in a minute.",
    };
  }
  await deps.withTenant(input.tenantId, (tx) =>
    tx
      .insert(billingSubscriptions)
      .values({
        id: made.value.id,
        tenantId: input.tenantId,
        plan: input.plan,
        status: "created",
        replacesId,
        createdAt: now,
      })
      .onConflictDoNothing(),
  );
  return { ok: true, subscriptionId: made.value.id, keyId: deps.billing.keyId };
}

/**
 * Checkout's success report (F16.9): was OUR stored subscription really paid? Nothing changes
 * here either way; the page only decides whether to wait for the webhook. The signature is
 * checked first. If it doesn't match, Razorpay is asked directly: other apps may use the same account, and the
 * key has two secrets, and a real reply on 23 Dec 2026 didn't match ours.
 */
export async function checkCheckoutReport(
  deps: BillingDeps,
  input: { tenantId: string; subscriptionId: string; paymentId: string; signature: string },
): Promise<boolean> {
  const [row] = await deps.withTenant(input.tenantId, (tx) =>
    tx
      .select({ id: billingSubscriptions.id })
      .from(billingSubscriptions)
      .where(eq(billingSubscriptions.id, input.subscriptionId)),
  );
  if (!row) return false;
  if (deps.billing.checkoutSignatureMatches(row.id, input.paymentId, input.signature)) return true;
  const now = await deps.billing.getSubscription(row.id);
  return (
    now.ok && now.value.id === row.id && ["authenticated", "active"].includes(now.value.status)
  );
}

/** Whether the webhook has made this subscription the current, active one yet. */
export async function subscriptionIsLive(
  tx: Tx,
  tenantId: string,
  subscriptionId: string,
): Promise<boolean> {
  const [t] = await tx
    .select({ currentId: tenants.billingSubscriptionId, status: tenants.subscriptionStatus })
    .from(tenants)
    .where(eq(tenants.id, tenantId));
  return t?.currentId === subscriptionId && t.status === "active";
}
