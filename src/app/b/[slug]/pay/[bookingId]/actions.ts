"use server";

// The pay page's three actions (ARCHITECTURE section 5): open Checkout on the booking's order,
// report Checkout's success, and poll the booking's status. Each finds the booking by the manage
// token in the pay cookie, inside the tenant from the path; another browser gets NOT_FOUND.

import { cookies } from "next/headers";
import { z } from "zod";
import { env } from "@/env";
import { hashManageToken } from "@/lib/booking/tokens";
import { withTenant } from "@/lib/db";
import { ensureOrder, reportPayment } from "@/lib/payments/deposits";
import { depositNotes } from "@/lib/payments/marker";
import { DEPOSIT_CURRENCY } from "@/lib/payments/provider";
import { paymentProvider } from "@/lib/payments/app-deps";
import { DEMO_PREFILL } from "@/lib/payments/checkout";
import { TOKEN_SHAPE } from "@/lib/public/booking-view";
import { payCookie } from "@/lib/public/confirm-cookie";
import { payView, type PayState } from "@/lib/public/pay-view";
import { getTenantBySlug } from "@/lib/tenancy/resolve-tenant";

type Found = { tenantId: string; tenantName: string; accentHex: string; tokenHash: Buffer };

async function found(slug: string, bookingId: string): Promise<Found | null> {
  if (!z.uuid().safeParse(bookingId).success) return null;
  const tenant = await getTenantBySlug(slug);
  const pepper = env.TOKEN_PEPPER;
  if (!tenant || !pepper) return null;
  const token = (await cookies()).get(payCookie(tenant.slug, bookingId).name)?.value;
  if (!token || !TOKEN_SHAPE.test(token)) return null;
  return {
    tenantId: tenant.id,
    tenantName: tenant.name,
    accentHex: tenant.accentHex,
    tokenHash: hashManageToken(token, pepper),
  };
}

export type CheckoutOptions = {
  key: string;
  order_id: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  timeout: number;
  prefill: { email: string; contact: string; name: string };
  readonly: { email: boolean; contact: boolean };
  remember_customer: boolean;
  notes: Record<string, string>;
  theme: { color: string };
};

export type StartResult =
  | { ok: true; options: CheckoutOptions }
  | { ok: false; code: "NOT_FOUND" | "NOT_PAYABLE" | "UNAVAILABLE"; message: string };

const GONE = "This booking can't be paid for any more. Reload the page to see why.";

/** The Checkout options for the booking's own order; the amount is the stored deposit. */
export async function startPayment(slug: string, bookingId: string): Promise<StartResult> {
  const f = await found(slug, bookingId);
  const provider = paymentProvider();
  if (!f) return { ok: false, code: "NOT_FOUND", message: GONE };
  if (!provider) {
    return { ok: false, code: "UNAVAILABLE", message: "Online payment isn't available right now." };
  }
  const now = new Date();
  const view = await withTenant(f.tenantId, (tx) =>
    payView(tx, { tenantId: f.tenantId, tokenHash: f.tokenHash, bookingId, now }),
  );
  if (!view) return { ok: false, code: "NOT_FOUND", message: GONE };
  if (view.state !== "pay") return { ok: false, code: "NOT_PAYABLE", message: GONE };
  const order = await ensureOrder({ provider, withTenant }, f.tenantId, bookingId, now);
  if (!order.ok) {
    return order.code === "NOT_PAYABLE"
      ? { ok: false, code: "NOT_PAYABLE", message: GONE }
      : {
          ok: false,
          code: "UNAVAILABLE",
          message: "We couldn't reach Razorpay. We're still holding your time: try again.",
        };
  }
  return {
    ok: true,
    options: {
      key: provider.keyId,
      order_id: order.orderId,
      amount: order.amountCents,
      currency: DEPOSIT_CURRENCY,
      name: f.tenantName,
      description: `Deposit: ${view.booking.serviceName}`,
      // F9.3: Checkout closes when our hold ends.
      timeout: Math.max(1, Math.floor((order.holdExpiresAt.getTime() - now.getTime()) / 1000)),
      // F9.9: never the visitor's own details, so Razorpay has no real person to write to.
      prefill: DEMO_PREFILL,
      readonly: { email: true, contact: true },
      // Documented Checkout option: don't offer to save the card.
      remember_customer: false,
      notes: depositNotes(f.tenantId, bookingId),
      theme: { color: f.accentHex },
    },
  };
}

const reported = z.object({
  paymentId: z.string().max(64),
  orderId: z.string().max(64),
  signature: z.string().max(128),
});

export type ReportResult = { ok: true } | { ok: false; message: string };

/** Checkout's success (F9.4): checked, never trusted to confirm. */
export async function reportPaymentAction(
  slug: string,
  bookingId: string,
  input: unknown,
): Promise<ReportResult> {
  const f = await found(slug, bookingId);
  const parsed = reported.safeParse(input);
  const provider = paymentProvider();
  if (!f || !parsed.success || !provider) return { ok: false, message: GONE };
  const r = await reportPayment(
    { provider, withTenant },
    f.tenantId,
    { bookingId, paymentId: parsed.data.paymentId, signature: parsed.data.signature },
    new Date(),
  );
  if (r.ok) return r;
  console.error(`Checkout report for booking ${bookingId} refused: ${r.code}.`);
  return {
    ok: false,
    message:
      "We couldn't check that payment. If money left your card it is safe: reload this page in a minute.",
  };
}

/** Polled every 2 s while confirming. */
export async function bookingStatus(slug: string, bookingId: string): Promise<PayState | null> {
  const f = await found(slug, bookingId);
  if (!f) return null;
  const view = await withTenant(f.tenantId, (tx) =>
    payView(tx, { tenantId: f.tenantId, tokenHash: f.tokenHash, bookingId, now: new Date() }),
  );
  return view?.state ?? null;
}
