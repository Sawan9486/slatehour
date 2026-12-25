// HMAC SHA-256 checks, in constant time (razorpay.com/docs, read 23 Dec 2026):
//   Checkout success: hex HMAC of "order_id|payment_id" with the key secret.
//   Subscription Checkout: hex HMAC of "payment_id|subscription_id" with the key secret, the
//                     subscription ID being OUR stored one (subscriptions integration guide).
//   Webhook:          hex HMAC of the raw request body with the webhook secret.

import { createHmac, timingSafeEqual } from "node:crypto";

function hexMatches(expected: Buffer, given: string): boolean {
  if (!/^[0-9a-f]{64}$/i.test(given)) return false;
  return timingSafeEqual(expected, Buffer.from(given, "hex"));
}

export function hmacHex(secret: string, message: string): string {
  return createHmac("sha256", secret).update(message, "utf8").digest("hex");
}

export function checkoutSignatureMatches(
  keySecret: string,
  orderId: string,
  paymentId: string,
  signature: string,
): boolean {
  if (!orderId || !paymentId) return false;
  const expected = createHmac("sha256", keySecret).update(`${orderId}|${paymentId}`).digest();
  return hexMatches(expected, signature);
}

export function subscriptionSignatureMatches(
  keySecret: string,
  subscriptionId: string,
  paymentId: string,
  signature: string,
): boolean {
  if (!subscriptionId || !paymentId) return false;
  const expected = createHmac("sha256", keySecret)
    .update(`${paymentId}|${subscriptionId}`)
    .digest();
  return hexMatches(expected, signature);
}

export function webhookSignatureMatches(
  webhookSecret: string,
  rawBody: string,
  signature: string,
): boolean {
  const expected = createHmac("sha256", webhookSecret).update(rawBody, "utf8").digest();
  return hexMatches(expected, signature.trim());
}
