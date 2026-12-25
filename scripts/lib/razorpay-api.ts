// A small REST client for the Razorpay checks in scripts/. fetch only, no SDK.
// Not the app's payment code: that is src/lib/payments/provider.ts and its adapter.
// Shapes from razorpay.com/docs/api (read 23 Dec 2026).
//
// Other apps may use the same Razorpay account. These scripts only ever create
// objects, every one tagged with SLATEHOUR_NOTES, and never edit, cancel or delete anything that
// isn't theirs. Keys never appear in output or errors.

import { createHmac, timingSafeEqual } from "node:crypto";
import { checkKeyId, checkKeySecret, KeyInputError } from "./env-file.ts";

export const API = "https://api.razorpay.com/v1";

/** The marker on everything Slatehour creates. The webhook ignores events without it. */
export const SLATEHOUR_NOTES = { app: "slatehour" } as const;

export type Credentials = { keyId: string; keySecret: string };

/** From RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET. Refuses a live key; never echoes a value. */
export function credentialsFrom(env: Record<string, string | undefined>): Credentials {
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
    throw new KeyInputError(
      "RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET aren't set. Enter them first: pnpm razorpay:keys",
    );
  }
  return {
    keyId: checkKeyId(env.RAZORPAY_KEY_ID),
    keySecret: checkKeySecret(env.RAZORPAY_KEY_SECRET),
  };
}

export type RazorpayError = {
  status: number;
  code: string;
  description: string;
  field?: string;
  reason?: string;
};

export type Result<T> = { ok: true; data: T } | { ok: false; error: RazorpayError };

export type Fetch = typeof fetch;

/** One API call with Basic auth. Errors come back as Razorpay's code and description. */
export async function call<T>(
  creds: Credentials,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  fetchImpl: Fetch = fetch,
): Promise<Result<T>> {
  const auth = Buffer.from(`${creds.keyId}:${creds.keySecret}`).toString("base64");
  let response: Response;
  try {
    response = await fetchImpl(`${API}${path}`, {
      method,
      headers: {
        authorization: `Basic ${auth}`,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    return {
      ok: false,
      error: { status: 0, code: "NETWORK_ERROR", description: "Razorpay could not be reached." },
    };
  }
  let json: unknown = null;
  try {
    json = await response.json();
  } catch {
    // Not JSON: the status says enough.
  }
  if (response.ok) return { ok: true, data: json as T };
  const e = (json as { error?: Record<string, unknown> } | null)?.error;
  const text = (v: unknown) => (typeof v === "string" && v && v !== "NA" ? v : undefined);
  return {
    ok: false,
    error: {
      status: response.status,
      code: text(e?.code) ?? `HTTP_${response.status}`,
      description:
        text(e?.description) ??
        text((json as { message?: unknown } | null)?.message) ??
        "No description.",
      field: text(e?.field),
      reason: text(e?.reason),
    },
  };
}

export function describe(error: RazorpayError): string {
  const extra = [error.field && `field ${error.field}`, error.reason && `reason ${error.reason}`]
    .filter(Boolean)
    .join(", ");
  return `HTTP ${error.status} ${error.code}: ${error.description}${extra ? ` (${extra})` : ""}`;
}

/** Checkout's payment signature: HMAC SHA-256 of "order_id|payment_id" with the key secret. */
export function signatureMatches(
  keySecret: string,
  orderId: string,
  paymentId: string,
  signature: string,
): boolean {
  const expected = createHmac("sha256", keySecret).update(`${orderId}|${paymentId}`).digest();
  const given = /^[0-9a-f]{64}$/i.test(signature) ? Buffer.from(signature, "hex") : null;
  return given !== null && timingSafeEqual(expected, given);
}

export type Order = {
  id: string;
  amount: number;
  currency: string;
  status: string;
  notes: Record<string, string> | unknown[];
};
export type Plan = { id: string; period: string; item: { amount: number; currency: string } };
export type Subscription = { id: string; status: string; plan_id: string; short_url?: string };
export type Payment = {
  id: string;
  order_id: string | null;
  amount: number;
  currency: string;
  status: string;
  method: string;
  international: boolean;
  captured: boolean;
  amount_refunded: number;
  refund_status: string | null;
  contact?: string | null;
};
export type Refund = { id: string; status: string; amount: number; speed_processed?: string };

/** An order of `amountCents` USD (smallest unit), tagged as Slatehour's. */
export function createUsdOrder(
  creds: Credentials,
  amountCents: number,
  purpose: string,
  fetchImpl?: Fetch,
): Promise<Result<Order>> {
  return call<Order>(
    creds,
    "POST",
    "/orders",
    {
      amount: amountCents,
      currency: "USD",
      receipt: `slatehour-check-${Date.now()}`,
      notes: { ...SLATEHOUR_NOTES, purpose },
    },
    fetchImpl,
  );
}

/** True when the order carries Slatehour's marker: only those may be refunded by these scripts. */
export function isSlatehourOrder(order: Order): boolean {
  return !Array.isArray(order.notes) && order.notes?.app === SLATEHOUR_NOTES.app;
}
