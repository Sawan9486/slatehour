// The payment provider seam (ARCHITECTURE.md section 3). Deposits talk to this interface only;
// razorpay.ts is the one adapter built. Another provider (Stripe, say) would be a second adapter.
//
// Every call is safe to repeat: order creation is harmless to repeat (an unused order is never
// paid), and a refund carries an idempotency key made from the booking ID.

/** The demo's money: prices and deposits are USD cents (DEMO_DATA.md; a test order confirmed it). */
export const DEPOSIT_CURRENCY = "USD";

export type ProviderError = {
  /** HTTP status, or 0 when the provider couldn't be reached. */
  status: number;
  /** The provider's error code, e.g. BAD_REQUEST_ERROR, or NETWORK_ERROR. */
  code: string;
  description: string;
};

export type ProviderResult<T> = { ok: true; value: T } | { ok: false; error: ProviderError };

export type RefundStatus = "pending" | "processed" | "failed";

export interface PaymentProvider {
  /** Public: Checkout gets it. */
  readonly keyId: string;
  createOrder(input: {
    amountCents: number;
    currency: typeof DEPOSIT_CURRENCY;
    receipt: string;
    notes: Record<string, string>;
  }): Promise<ProviderResult<{ orderId: string; amountCents: number; currency: string }>>;
  refund(input: {
    paymentId: string;
    amountCents: number;
    idempotencyKey: string;
    notes: Record<string, string>;
  }): Promise<ProviderResult<{ refundId: string; status: RefundStatus }>>;
  /** Checkout's success signature, checked against OUR stored order ID. */
  checkoutSignatureMatches(orderId: string, paymentId: string, signature: string): boolean;
  /** The webhook's X-Razorpay-Signature over the raw body. */
  webhookSignatureMatches(rawBody: string, signature: string): boolean;
}
