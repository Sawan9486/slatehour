"use server";

import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { env } from "@/env";
import type { Alternative } from "@/lib/booking/alternatives";
import { cancelByToken, rescheduleByToken } from "@/lib/booking/manage";
import { appDepositDeps } from "@/lib/payments/app-deps";
import { refundDeposit } from "@/lib/payments/deposits";
import { withTenant } from "@/lib/db";
import { writeCanceledEmail, writeChangedEmail } from "@/lib/email/booking-emails";
import { deliverCopies, deliveryConfig, recordDelivery, type WrittenEmail } from "@/lib/email/send";
import { tokenHashFromUrl } from "@/lib/public/manage-token";
import { getTenantBySlug } from "@/lib/tenancy/resolve-tenant";

export type ManageState =
  | { status: "idle" }
  | { status: "error"; attempt: number; message: string }
  | { status: "taken"; attempt: number; takenStart: string; alternatives: Alternative[] };

const TOO_LATE = "It's too late to change this online. Please call us.";
const GONE = "This booking can't be changed online any more.";

const choice = z.object({
  staffId: z.union([z.literal("any"), z.uuid()]),
  start: z.iso.datetime({ offset: true }).transform((s) => new Date(s)),
});

async function deliver(tenantId: string, written: WrittenEmail[]) {
  const config = deliveryConfig(env);
  if (config.mode === "outbox" || written.length === 0) return;
  await withTenant(tenantId, (tx) => deliverCopies(written, config, null, recordDelivery(tx)));
}

const attemptOf = (s: ManageState) => (s.status === "idle" ? 0 : s.attempt) + 1;

export async function rescheduleAction(
  slug: string,
  token: string,
  previous: ManageState,
  form: FormData,
): Promise<ManageState> {
  const tenant = await getTenantBySlug(slug);
  if (!tenant) notFound();
  const attempt = attemptOf(previous);
  const hash = tokenHashFromUrl(token);
  const parsed = choice.safeParse({ staffId: form.get("staffId"), start: form.get("start") });
  if (!hash) return { status: "error", attempt, message: GONE };
  if (!parsed.success) {
    return { status: "error", attempt, message: "Please choose a time again." };
  }
  const now = new Date();
  const config = deliveryConfig(env);
  const outcome = await withTenant(tenant.id, async (tx) => {
    const r = await rescheduleByToken(tx, {
      tokenHash: hash,
      staffChoice: parsed.data.staffId,
      start: parsed.data.start,
      now,
    });
    if (!r.ok) return { r, written: [] as WrittenEmail[] };
    const email = await writeChangedEmail(tx, tenant.id, r.bookingId, r.previousStart, {
      appUrl: env.NEXT_PUBLIC_APP_URL,
      config,
      now,
    });
    return { r, written: [email] };
  });
  await deliver(tenant.id, outcome.written);
  const r = outcome.r;
  if (r.ok) redirect(`/b/${tenant.slug}/m/${token}?done=moved`);
  switch (r.code) {
    case "SLOT_TAKEN":
      return {
        status: "taken",
        attempt,
        takenStart: parsed.data.start.toISOString(),
        alternatives: r.alternatives,
      };
    case "SAME_TIME":
      return { status: "error", attempt, message: "That's the time you already have." };
    case "NOT_ALLOWED":
      return { status: "error", attempt, message: r.reason === "outside_window" ? TOO_LATE : GONE };
    default:
      return { status: "error", attempt, message: GONE };
  }
}

export async function cancelAction(
  slug: string,
  token: string,
  previous: ManageState,
): Promise<ManageState> {
  const tenant = await getTenantBySlug(slug);
  if (!tenant) notFound();
  const attempt = attemptOf(previous);
  const hash = tokenHashFromUrl(token);
  if (!hash) return { status: "error", attempt, message: GONE };
  const now = new Date();
  const config = deliveryConfig(env);
  const outcome = await withTenant(tenant.id, async (tx) => {
    const r = await cancelByToken(tx, { tokenHash: hash, now });
    if (!r.ok) return { r, written: [] as WrittenEmail[] };
    const email = await writeCanceledEmail(tx, tenant.id, r.bookingId, {
      appUrl: env.NEXT_PUBLIC_APP_URL,
      config,
      now,
    });
    return { r, written: [email] };
  });
  await deliver(tenant.id, outcome.written);
  const r = outcome.r;
  // F23: the deposit refund, after the commit. If Razorpay refuses or can't be reached, the
  // booking stays refund_due and the expire-holds job asks again with the same key.
  const deps = r.ok && r.refundDue ? appDepositDeps() : null;
  if (r.ok && deps) await refundDeposit(deps, tenant.id, r.bookingId, new Date());
  if (r.ok) redirect(`/b/${tenant.slug}/m/${token}?done=canceled`);
  return {
    status: "error",
    attempt,
    message: r.code === "NOT_ALLOWED" && r.reason === "outside_window" ? TOO_LATE : GONE,
  };
}
