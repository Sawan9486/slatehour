// The Razorpay adapter: REST with fetch and Basic auth, no SDK (no new dependency). Shapes from
// razorpay.com/docs/api, read 23 Dec 2026: POST /v1/orders, POST /v1/payments/{id}/refund (with
// X-Refund-Idempotency); and for billing POST /v1/subscriptions, GET and PATCH
// /v1/subscriptions/{id}, POST /v1/subscriptions/{id}/cancel, GET /v1/invoices?subscription_id=.
// Test mode only: env.ts refuses any key ID but rzp_test_. Keys never appear in errors or logs.

import type { BillingProvider, InvoiceInfo, SubscriptionInfo } from "./billing-provider";
import type { PaymentProvider, ProviderError, ProviderResult, RefundStatus } from "./provider";
import {
  checkoutSignatureMatches,
  subscriptionSignatureMatches,
  webhookSignatureMatches,
} from "./signatures";

const API = "https://api.razorpay.com/v1";

export type RazorpayConfig = {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  /** Tests only: a fake Razorpay on this machine (env.ts allows loopback only). */
  apiUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

type Request = <T>(
  method: "GET" | "POST" | "PATCH",
  path: string,
  body?: unknown,
  headers?: Record<string, string>,
) => Promise<ProviderResult<T>>;

function requester(config: RazorpayConfig): Request {
  const base = (config.apiUrl ?? API).replace(/\/$/, "");
  const auth = `Basic ${Buffer.from(`${config.keyId}:${config.keySecret}`).toString("base64")}`;
  const doFetch = config.fetchImpl ?? fetch;
  return async <T>(
    method: "GET" | "POST" | "PATCH",
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<ProviderResult<T>> => {
    let response: Response;
    try {
      response = await doFetch(`${base}${path}`, {
        method,
        headers: {
          authorization: auth,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(config.timeoutMs ?? 8000),
        cache: "no-store",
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
      // Not JSON; the status says enough.
    }
    if (response.ok) return { ok: true, value: json as T };
    return { ok: false, error: errorOf(response.status, json) };
  };
}

export function razorpayProvider(config: RazorpayConfig): PaymentProvider {
  const request = requester(config);
  const post = <T>(path: string, body: unknown, headers: Record<string, string> = {}) =>
    request<T>("POST", path, body, headers);

  return {
    keyId: config.keyId,

    async createOrder(input) {
      const r = await post<{ id: string; amount: number; currency: string }>("/orders", {
        amount: input.amountCents,
        currency: input.currency,
        receipt: input.receipt,
        notes: input.notes,
      });
      if (!r.ok) return r;
      if (typeof r.value?.id !== "string" || !r.value.id.startsWith("order_")) {
        return { ok: false, error: malformed("order") };
      }
      return {
        ok: true,
        value: { orderId: r.value.id, amountCents: r.value.amount, currency: r.value.currency },
      };
    },

    async refund(input) {
      const r = await post<{ id: string; status: string }>(
        `/payments/${encodeURIComponent(input.paymentId)}/refund`,
        { amount: input.amountCents, speed: "normal", notes: input.notes },
        { "x-refund-idempotency": input.idempotencyKey },
      );
      if (!r.ok) return r;
      if (typeof r.value?.id !== "string" || !r.value.id.startsWith("rfnd_")) {
        return { ok: false, error: malformed("refund") };
      }
      const status: RefundStatus =
        r.value.status === "processed"
          ? "processed"
          : r.value.status === "failed"
            ? "failed"
            : "pending";
      return { ok: true, value: { refundId: r.value.id, status } };
    },

    checkoutSignatureMatches: (orderId, paymentId, signature) =>
      checkoutSignatureMatches(config.keySecret, orderId, paymentId, signature),

    webhookSignatureMatches: (rawBody, signature) =>
      webhookSignatureMatches(config.webhookSecret, rawBody, signature),
  };
}

type RawSubscription = {
  id?: unknown;
  plan_id?: unknown;
  status?: unknown;
  current_end?: unknown;
  charge_at?: unknown;
  has_scheduled_changes?: unknown;
  change_scheduled_at?: unknown;
  payment_method?: unknown;
  notes?: unknown;
};

const unix = (v: unknown) => (typeof v === "number" && v > 0 ? new Date(v * 1000) : null);
const str = (v: unknown) => (typeof v === "string" && v ? v : null);

/** Razorpay's subscription entity, read defensively; null when it has no sub_ ID. */
export function subscriptionOf(raw: unknown): SubscriptionInfo | null {
  const s = (raw ?? {}) as RawSubscription;
  const id = str(s.id);
  if (!id?.startsWith("sub_")) return null;
  return {
    id,
    planId: str(s.plan_id) ?? "",
    status: str(s.status) ?? "created",
    currentEnd: unix(s.current_end),
    chargeAt: unix(s.charge_at),
    hasScheduledChanges: s.has_scheduled_changes === true,
    changeScheduledAt: unix(s.change_scheduled_at),
    paymentMethod: str(s.payment_method),
    notes: s.notes,
  };
}

function invoiceOf(raw: unknown): InvoiceInfo | null {
  const i = (raw ?? {}) as Record<string, unknown>;
  const id = str(i.id);
  if (!id || typeof i.amount !== "number" || !str(i.currency)) return null;
  return {
    id,
    amount: i.amount,
    amountPaid: typeof i.amount_paid === "number" ? i.amount_paid : 0,
    currency: str(i.currency)!,
    status: str(i.status) ?? "issued",
    issuedAt: unix(i.issued_at),
    paidAt: unix(i.paid_at),
    billingStart: unix(i.billing_start),
    billingEnd: unix(i.billing_end),
    shortUrl: str(i.short_url),
  };
}

export function razorpayBilling(config: RazorpayConfig): BillingProvider {
  const request = requester(config);
  const one = async (
    r: Promise<ProviderResult<unknown>>,
  ): Promise<ProviderResult<SubscriptionInfo>> => {
    const res = await r;
    if (!res.ok) return res;
    const sub = subscriptionOf(res.value);
    return sub ? { ok: true, value: sub } : { ok: false, error: malformed("subscription") };
  };
  const path = (id: string) => `/subscriptions/${encodeURIComponent(id)}`;
  return {
    keyId: config.keyId,
    createSubscription: (input) =>
      one(
        request("POST", "/subscriptions", {
          plan_id: input.planId,
          total_count: input.totalCount,
          quantity: 1,
          customer_notify: false,
          notes: input.notes,
        }),
      ),
    getSubscription: (id) => one(request("GET", path(id))),
    changePlan: (id, planId, when) =>
      one(
        request("PATCH", path(id), {
          plan_id: planId,
          schedule_change_at: when,
          customer_notify: false,
        }),
      ),
    cancel: (id, atCycleEnd) =>
      one(request("POST", `${path(id)}/cancel`, { cancel_at_cycle_end: atCycleEnd })),
    async listInvoices(subscriptionId) {
      const r = await request<{ items?: unknown[] }>(
        "GET",
        `/invoices?subscription_id=${encodeURIComponent(subscriptionId)}&count=100`,
      );
      if (!r.ok) return r;
      const items = Array.isArray(r.value?.items) ? r.value.items : [];
      return { ok: true, value: items.map(invoiceOf).filter((i): i is InvoiceInfo => i !== null) };
    },
    checkoutSignatureMatches: (subscriptionId, paymentId, signature) =>
      subscriptionSignatureMatches(config.keySecret, subscriptionId, paymentId, signature),
  };
}

function malformed(what: string): ProviderError {
  return {
    status: 200,
    code: "MALFORMED_RESPONSE",
    description: `Razorpay's ${what} reply had no ID.`,
  };
}

/** Razorpay's { error: { code, description } }, or the HTTP status when there's none. */
export function errorOf(status: number, json: unknown): ProviderError {
  const e = (json as { error?: { code?: unknown; description?: unknown } } | null)?.error;
  const text = (v: unknown) =>
    typeof v === "string" && v && v !== "NA" ? v.slice(0, 300) : undefined;
  return {
    status,
    code: text(e?.code) ?? `HTTP_${status}`,
    description: text(e?.description) ?? "No description.",
  };
}
