// The billing side of the provider seam (PRD F16): Razorpay Subscriptions. Kept apart from the
// deposit interface in provider.ts so each can be faked on its own in tests. razorpay.ts builds
// both from the same keys.

import type { ProviderResult } from "./provider";

export type SubscriptionInfo = {
  id: string;
  planId: string;
  status: string;
  /** End of the paid period, when Razorpay has one. */
  currentEnd: Date | null;
  /** When the next charge is due. */
  chargeAt: Date | null;
  hasScheduledChanges: boolean;
  changeScheduledAt: Date | null;
  /** card, upi, emandate … once authorised; null before. */
  paymentMethod: string | null;
  notes: unknown;
};

export type InvoiceInfo = {
  id: string;
  amount: number;
  amountPaid: number;
  currency: string;
  /** draft, issued, partially_paid, paid, expired, cancelled, deleted. */
  status: string;
  issuedAt: Date | null;
  paidAt: Date | null;
  billingStart: Date | null;
  billingEnd: Date | null;
  shortUrl: string | null;
};

export interface BillingProvider {
  /** Public: Checkout gets it. */
  readonly keyId: string;
  createSubscription(input: {
    planId: string;
    /** Monthly charges before it completes; Razorpay requires a count. */
    totalCount: number;
    notes: Record<string, string>;
  }): Promise<ProviderResult<SubscriptionInfo>>;
  getSubscription(id: string): Promise<ProviderResult<SubscriptionInfo>>;
  /** PATCH plan_id; "now" for an upgrade, "cycle_end" for a downgrade. */
  changePlan(
    id: string,
    planId: string,
    when: "now" | "cycle_end",
  ): Promise<ProviderResult<SubscriptionInfo>>;
  cancel(id: string, atCycleEnd: boolean): Promise<ProviderResult<SubscriptionInfo>>;
  listInvoices(subscriptionId: string): Promise<ProviderResult<InvoiceInfo[]>>;
  /** Checkout's subscription signature: HMAC of "payment_id|subscription_id" (OUR stored ID). */
  checkoutSignatureMatches(subscriptionId: string, paymentId: string, signature: string): boolean;
}
