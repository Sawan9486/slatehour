// Plans and their prices (PRD F16.1, section 13 item 6). The rate card shows USD list prices:
// the audience is US businesses. The test checkout bills the Razorpay plans, whose currency and
// amounts come from the environment (INR on this account, which refuses USD plans), and the
// billing page says so beside the button. Pure apart from reading the env object it is given.

import type { Env } from "@/lib/env-schema";
import type { PaidPlan, Plan } from "@/lib/db/values";

/** USD list prices in cents, a month. */
export const LIST_PRICE_USD_CENTS: Record<Plan, number> = {
  starter: 0,
  studio: 2900,
  practice: 7900,
};

export type BillingConfig = {
  currency: string;
  /** What the test plan really charges, in the currency's smallest unit. */
  amounts: Record<PaidPlan, number>;
  planIds: Record<PaidPlan, string | null>;
};

export function billingConfig(
  env: Pick<
    Env,
    | "BILLING_CURRENCY"
    | "BILLING_AMOUNT_STUDIO"
    | "BILLING_AMOUNT_PRACTICE"
    | "RAZORPAY_PLAN_STUDIO"
    | "RAZORPAY_PLAN_PRACTICE"
  >,
): BillingConfig {
  return {
    currency: env.BILLING_CURRENCY,
    amounts: { studio: env.BILLING_AMOUNT_STUDIO, practice: env.BILLING_AMOUNT_PRACTICE },
    planIds: {
      studio: env.RAZORPAY_PLAN_STUDIO ?? null,
      practice: env.RAZORPAY_PLAN_PRACTICE ?? null,
    },
  };
}

/** Both plans are set up (scripts/razorpay-setup.ts wrote their IDs). */
export const plansReady = (c: BillingConfig) => Boolean(c.planIds.studio && c.planIds.practice);

/** Our plan for a Razorpay plan ID, or null for a plan that isn't ours. */
export function planForPlanId(
  c: BillingConfig,
  planId: string | null | undefined,
): PaidPlan | null {
  if (!planId) return null;
  if (planId === c.planIds.studio) return "studio";
  if (planId === c.planIds.practice) return "practice";
  return null;
}

/** Studio < Practice: an upgrade applies now, a downgrade at the end of the paid month (F16.4). */
export const PLAN_RANK: Record<Plan, number> = { starter: 0, studio: 1, practice: 2 };

/**
 * An amount in a currency's smallest unit, as people read it: "₹2,500", "$29", "₹2,499.50".
 * Never shows one currency's amount with another's symbol.
 */
export function formatMinor(amount: number, currency: string): string {
  const digits =
    new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions()
      .maximumFractionDigits ?? 2;
  const value = amount / 10 ** digits;
  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: Number.isInteger(value) ? 0 : digits,
    maximumFractionDigits: digits,
  }).format(value);
}
