"use server";

import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { env } from "@/env";
import { clientIp, ipSourceFor } from "@/lib/auth/client-ip";
import type { Alternative } from "@/lib/booking/alternatives";
import { withTenant } from "@/lib/db";
import { writeBookedEmails } from "@/lib/email/booking-emails";
import { deliverCopies, deliveryConfig, recordDelivery } from "@/lib/email/send";
import { bookPublic } from "@/lib/public/book";
import { pausedLine } from "@/lib/public/paused";
import { FIELDS, parseDetails, parseSlotChoice, type FieldName } from "@/lib/public/booking-form";
import { confirmCookie, payCookie } from "@/lib/public/confirm-cookie";
import { ensureOrder } from "@/lib/payments/deposits";
import { paymentProvider } from "@/lib/payments/app-deps";
import { BOOKING_LIMIT, hitLimit, ipKey } from "@/lib/rate-limit";
import { getTenantBySlug } from "@/lib/tenancy/resolve-tenant";

export type Values = Partial<Record<FieldName, string>>;

export type BookState =
  | { status: "idle" }
  | {
      status: "invalid";
      attempt: number;
      values: Values;
      fieldErrors: Partial<Record<FieldName, string>>;
    }
  | {
      status: "taken";
      attempt: number;
      values: Values;
      takenStart: string;
      alternatives: Alternative[];
    }
  | { status: "limited"; attempt: number; values: Values }
  | { status: "error"; attempt: number; values: Values; message: string };

function valuesOf(form: FormData): Values {
  const out: Values = {};
  for (const name of FIELDS) {
    const v = form.get(name);
    if (typeof v === "string") out[name] = v.slice(0, 2000);
  }
  return out;
}

/**
 * Step 3 of the booking flow (PRD F6.4 to F6.6). The tenant comes from the slug bound in by the
 * page; the form contributes only the slot choice and the client's details.
 */
export async function submitBooking(
  slug: string,
  previous: BookState,
  form: FormData,
): Promise<BookState> {
  const tenant = await getTenantBySlug(slug);
  if (!tenant) notFound();
  const attempt = (previous.status === "idle" ? 0 : previous.attempt) + 1;
  const values = valuesOf(form);

  const slot = parseSlotChoice(form);
  if (!slot) {
    return {
      status: "error",
      attempt,
      values,
      message: "We couldn't read the time you chose. Please choose a time again.",
    };
  }
  const details = parseDetails(form);
  if (!details.ok) return { status: "invalid", attempt, values, fieldErrors: details.fieldErrors };

  const pepper = env.TOKEN_PEPPER;
  if (!pepper) {
    console.error("TOKEN_PEPPER is not set; public booking is off.");
    return {
      status: "error",
      attempt,
      values,
      message: "Online booking isn't available right now. Please call us to book.",
    };
  }

  const ip = clientIp(
    await headers(),
    ipSourceFor({ VERCEL: process.env.VERCEL }, new URL(env.NEXT_PUBLIC_APP_URL)),
  );
  const now = new Date();
  const delivery = deliveryConfig(env);
  const provider = paymentProvider();
  const outcome = await withTenant(tenant.id, async (tx) => {
    if (!(await hitLimit(tx, BOOKING_LIMIT, ipKey(BOOKING_LIMIT, ip), now))) return "limited";
    const booked = await bookPublic(tx, {
      tenantId: tenant.id,
      slot,
      details: details.details,
      now,
      pepper,
      depositsOnline: provider !== null,
    });
    if (!booked.ok) return { booked, written: [] };
    // A deposit booking is only held: its emails go when the order.paid webhook confirms it.
    if (booked.status === "pending_payment") return { booked, written: [] };
    // The confirmation and the business's notice, in the booking's own transaction.
    const written = await writeBookedEmails(tx, tenant.id, booked.bookingId, {
      appUrl: env.NEXT_PUBLIC_APP_URL,
      config: delivery,
      now,
    });
    return { booked, written };
  });
  if (outcome !== "limited" && outcome.written.length > 0 && delivery.mode !== "outbox") {
    await withTenant(tenant.id, (tx) =>
      deliverCopies(outcome.written, delivery, null, recordDelivery(tx)),
    );
  }
  const result = outcome === "limited" ? outcome : outcome.booked;

  if (result === "limited") return { status: "limited", attempt, values };
  if (!result.ok) {
    if (result.code === "SLOT_TAKEN") {
      return {
        status: "taken",
        attempt,
        values,
        takenStart: slot.start.toISOString(),
        alternatives: result.alternatives,
      };
    }
    if (result.code === "PAUSED") {
      return { status: "error", attempt, values, message: pausedLine(tenant.phone) };
    }
    return {
      status: "error",
      attempt,
      values,
      message: "That service or person can't be booked online any more. Please start again.",
    };
  }

  const jar = await cookies();
  const cookie = confirmCookie(tenant.slug, result.bookingId);
  jar.set(cookie.name, result.token, cookie.options);
  if (result.status === "pending_payment" && provider) {
    // F9.1: the order now, so the pay page opens Checkout at once. If Razorpay is slow or down,
    // the pay button makes the order instead.
    await ensureOrder({ provider, withTenant }, tenant.id, result.bookingId, new Date());
    const pay = payCookie(tenant.slug, result.bookingId);
    jar.set(pay.name, result.token, pay.options);
    redirect(pay.path);
  }
  redirect(cookie.path);
}
