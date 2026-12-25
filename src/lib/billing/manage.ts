// Managing a subscription (PRD F16.3 to F16.6): what the billing page shows, changing plan,
// canceling at the end of the paid month, and invoices read from Razorpay. Owner only: the
// actions and the page check the role first. Nothing here changes tenants.plan or
// subscription_status; it asks Razorpay, and the webhook brings the result (F16.9).

import { desc, eq, ne } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { billingSubscriptions, tenants } from "@/lib/db/schema";
import type { PaidPlan, Plan } from "@/lib/db/values";
import type { InvoiceInfo } from "@/lib/payments/billing-provider";
import type { ProviderError } from "@/lib/payments/provider";
import { PLAN_RANK } from "./config";
import { ENDED, type BillingDeps } from "./subscribe";

export type CurrentSubscription = {
  id: string;
  plan: PaidPlan;
  scheduledPlan: Plan | null;
  cancelAtPeriodEnd: boolean;
  currentEnd: Date | null;
  chargeAt: Date | null;
};

export type BillingOverview = {
  plan: Plan;
  status: string;
  timezone: string;
  pastDueSince: Date | null;
  /** The live subscription, or null: a seeded plan, never subscribed, or it has ended. */
  current: CurrentSubscription | null;
};

export async function billingOverview(tx: Tx, tenantId: string): Promise<BillingOverview> {
  const [t] = await tx
    .select({
      plan: tenants.plan,
      status: tenants.subscriptionStatus,
      timezone: tenants.timezone,
      pastDueSince: tenants.pastDueSince,
      currentId: tenants.billingSubscriptionId,
    })
    .from(tenants)
    .where(eq(tenants.id, tenantId));
  if (!t) throw new Error("Tenant not found inside its own transaction.");
  const [row] = t.currentId
    ? await tx.select().from(billingSubscriptions).where(eq(billingSubscriptions.id, t.currentId))
    : [];
  const live = row && !(ENDED as readonly string[]).includes(row.status) ? row : null;
  return {
    plan: t.plan as Plan,
    status: t.status,
    timezone: t.timezone,
    pastDueSince: t.pastDueSince,
    current: live && {
      id: live.id,
      plan: live.plan as PaidPlan,
      scheduledPlan: live.scheduledPlan as Plan | null,
      cancelAtPeriodEnd: live.cancelAtPeriodEnd,
      currentEnd: live.currentEnd,
      chargeAt: live.chargeAt,
    },
  };
}

type Failure<C extends string> = { ok: false; code: C; message: string };
const RETRY = "Razorpay couldn't be reached just now. Nothing changed: try again in a minute.";
const BUSY = "Razorpay is still working on the last change. Try again in a few seconds.";

/** Worth trying again as it is, rather than a refusal: no answer, a server error, or a lock. */
function passing(e: ProviderError): string | null {
  if (/another subscription operation/i.test(e.description)) return BUSY;
  return e.status === 0 || e.status === 429 || e.status >= 500 ? RETRY : null;
}

/** Why Razorpay won't change this subscription, for the page (F16.4). */
export function refusalReason(e: ProviderError): string {
  if (/\bupi\b/i.test(e.description)) return "Razorpay can't change a subscription paid by UPI.";
  if (/emandate/i.test(e.description)) {
    return "Razorpay can't change a subscription paid by bank mandate.";
  }
  // Seen on 23 Dec 2026: "Only offers can be updated … when payment mode is domestic card" and
  // "Can't update subscription immediately when card mandate is applicable".
  if (/domestic card|card mandate/i.test(e.description)) {
    return "Razorpay can't change a subscription paid with an Indian card.";
  }
  if (/authenticated or active/i.test(e.description)) {
    return "Razorpay only changes a subscription while its payments are up to date.";
  }
  return "Razorpay wouldn't change this subscription. It refuses changes on Indian cards and UPI.";
}

export type ChangeResult =
  | { ok: true; when: "now" | "cycle_end"; at: Date | null }
  | Failure<"UPDATE_REFUSED" | "NOT_POSSIBLE" | "PROVIDER">;

/**
 * Asks Razorpay to change plan: an upgrade now, a downgrade at the end of the paid month. A
 * refusal comes back as UPDATE_REFUSED, and the page offers a new subscription instead.
 */
export async function changePlan(
  deps: BillingDeps,
  input: { tenantId: string; plan: PaidPlan },
): Promise<ChangeResult> {
  const o = await deps.withTenant(input.tenantId, (tx) => billingOverview(tx, input.tenantId));
  const planId = deps.config.planIds[input.plan];
  const { current } = o;
  if (!planId || !current || current.plan === input.plan) {
    return { ok: false, code: "NOT_POSSIBLE", message: "Your plan has changed. Reload the page." };
  }
  if (current.cancelAtPeriodEnd || current.scheduledPlan) {
    return {
      ok: false,
      code: "NOT_POSSIBLE",
      message: "A change is already waiting. Reload the page.",
    };
  }
  const when = PLAN_RANK[input.plan] > PLAN_RANK[current.plan] ? "now" : "cycle_end";
  const r = await deps.billing.changePlan(current.id, planId, when);
  if (!r.ok) {
    const again = passing(r.error);
    if (again) return { ok: false, code: "PROVIDER", message: again };
    console.error(`Billing: plan change refused: ${r.error.code}.`);
    return { ok: false, code: "UPDATE_REFUSED", message: refusalReason(r.error) };
  }
  if (when === "cycle_end") {
    await deps.withTenant(input.tenantId, (tx) =>
      tx
        .update(billingSubscriptions)
        .set({ scheduledPlan: input.plan })
        .where(eq(billingSubscriptions.id, current.id)),
    );
  }
  return {
    ok: true,
    when,
    at:
      when === "now"
        ? null
        : (r.value.changeScheduledAt ?? r.value.currentEnd ?? current.currentEnd),
  };
}

export type CancelResult = { ok: true; until: Date | null } | Failure<"NOT_POSSIBLE" | "PROVIDER">;

/** Cancels at the end of the paid month (F16.5). Starter comes with the webhook, then. */
export async function cancelPlan(deps: BillingDeps, tenantId: string): Promise<CancelResult> {
  const { current } = await deps.withTenant(tenantId, (tx) => billingOverview(tx, tenantId));
  if (!current || current.cancelAtPeriodEnd) {
    return {
      ok: false,
      code: "NOT_POSSIBLE",
      message: "There's nothing to cancel. Reload the page.",
    };
  }
  let r = await deps.billing.cancel(current.id, true);
  // Nothing is paid for right now (every charge failed), so there is no month to run out.
  const noMonth = !r.ok && /no billing cycle/i.test(r.error.description);
  if (noMonth) r = await deps.billing.cancel(current.id, false);
  if (!r.ok) {
    console.error(`Billing: canceling failed: ${r.error.code}.`);
    return {
      ok: false,
      code: "PROVIDER",
      message:
        passing(r.error) ??
        "Razorpay wouldn't cancel this subscription. Nothing changed: try again later.",
    };
  }
  const until = noMonth ? null : (r.value.currentEnd ?? current.currentEnd);
  await deps.withTenant(tenantId, (tx) =>
    tx
      .update(billingSubscriptions)
      .set({ cancelAtPeriodEnd: true, ...(until ? { currentEnd: until } : {}) })
      .where(eq(billingSubscriptions.id, current.id)),
  );
  return { ok: true, until };
}

/** How many of the newest subscriptions invoices are read for: a replaced one's still count. */
const INVOICE_SUBSCRIPTIONS = 5;

/**
 * Every invoice of the business's subscriptions, newest first, read from Razorpay each time and
 * never stored. Only this business's own subscription IDs are asked about (row security). Null
 * when Razorpay didn't answer.
 */
export async function listInvoices(
  deps: BillingDeps,
  tenantId: string,
): Promise<InvoiceInfo[] | null> {
  const subs = await deps.withTenant(tenantId, (tx) =>
    tx
      .select({ id: billingSubscriptions.id })
      .from(billingSubscriptions)
      .where(ne(billingSubscriptions.status, "created"))
      .orderBy(desc(billingSubscriptions.createdAt))
      .limit(INVOICE_SUBSCRIPTIONS),
  );
  const lists = await Promise.all(subs.map((s) => deps.billing.listInvoices(s.id)));
  if (lists.some((l) => !l.ok)) return null;
  const time = (i: InvoiceInfo) => (i.issuedAt ?? i.paidAt ?? i.billingStart)?.getTime() ?? 0;
  return lists.flatMap((l) => (l.ok ? l.value : [])).sort((a, b) => time(b) - time(a));
}
