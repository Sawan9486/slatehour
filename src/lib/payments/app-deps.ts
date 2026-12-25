// The app's own wiring for deposits and the webhook: the configured provider, withTenant, the
// booked emails and their delivery. Tests build their own deps instead.

import { env } from "@/env";
import { withTenant } from "@/lib/db";
import { writeBookedEmails } from "@/lib/email/booking-emails";
import { deliverCopies, deliveryConfig, recordDelivery } from "@/lib/email/send";
import { billingConfig, plansReady } from "@/lib/billing/config";
import type { BillingDeps } from "@/lib/billing/subscribe";
import type { PaymentProvider } from "./provider";
import { razorpayBilling, razorpayProvider } from "./razorpay";
import type { DepositDeps } from "./deposits";
import type { WebhookDeps } from "./webhook";

export function appDepositDeps(): DepositDeps | null {
  const provider = paymentProvider();
  return provider ? { provider, withTenant } : null;
}

export function appWebhookDeps(): WebhookDeps | null {
  const base = appDepositDeps();
  if (!base) return null;
  const delivery = deliveryConfig(env);
  return {
    ...base,
    billing: appBillingDeps(),
    now: () => new Date(),
    writeBookedEmails: (tx, tenantId, bookingId, now) =>
      writeBookedEmails(tx, tenantId, bookingId, {
        appUrl: env.NEXT_PUBLIC_APP_URL,
        config: delivery,
        now,
      }),
    deliver: async (tenantId, written) => {
      if (delivery.mode === "outbox") return;
      await withTenant(tenantId, (tx) =>
        deliverCopies(written, delivery, null, recordDelivery(tx)),
      );
    },
  };
}

let cached: PaymentProvider | null | undefined;

/**
 * The configured provider, or null when deposits are switched off: all three of
 * RAZORPAY_KEY_ID (rzp_test_ only, env.ts), RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET are
 * needed. Without them a deposit service books at once (deposit owed, never shown paid).
 */
export function paymentProvider(): PaymentProvider | null {
  if (cached === undefined) {
    const { RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET } = env;
    cached =
      RAZORPAY_KEY_ID && RAZORPAY_KEY_SECRET && RAZORPAY_WEBHOOK_SECRET
        ? razorpayProvider({
            keyId: RAZORPAY_KEY_ID,
            keySecret: RAZORPAY_KEY_SECRET,
            webhookSecret: RAZORPAY_WEBHOOK_SECRET,
            apiUrl: env.RAZORPAY_API_URL,
          })
        : null;
  }
  return cached;
}

/**
 * Subscription billing (PRD F16), or null when it is off: the three Razorpay variables and both
 * plan IDs (from `pnpm razorpay:setup`) are needed.
 */
export function appBillingDeps(): BillingDeps | null {
  const config = billingConfig(env);
  const { RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET } = env;
  if (!RAZORPAY_KEY_ID || !RAZORPAY_KEY_SECRET || !RAZORPAY_WEBHOOK_SECRET || !plansReady(config)) {
    return null;
  }
  return {
    billing: razorpayBilling({
      keyId: RAZORPAY_KEY_ID,
      keySecret: RAZORPAY_KEY_SECRET,
      webhookSecret: RAZORPAY_WEBHOOK_SECRET,
      apiUrl: env.RAZORPAY_API_URL,
    }),
    config,
    withTenant,
    now: () => new Date(),
  };
}
