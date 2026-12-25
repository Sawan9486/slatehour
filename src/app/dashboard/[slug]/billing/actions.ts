"use server";

// Billing actions (PRD F16, ARCHITECTURE section 5): owner only, the role checked first. None of
// them changes the plan or its status: verified webhooks do (F16.9).

import { z } from "zod";
import { withTenant } from "@/lib/db";
import { PAID_PLANS } from "@/lib/db/values";
import { accessFailure, actionAccess } from "@/lib/dashboard/access";
import { fullDate } from "@/lib/billing/copy";
import { PLAN_LIMITS } from "@/lib/dashboard/plans";
import { tenantFacts } from "@/lib/dashboard/queries";
import { SUBSCRIBE_LIMIT } from "@/lib/rate-limit";
import { withinLimit } from "@/lib/request-limit";
import { appBillingDeps } from "@/lib/payments/app-deps";
import { subscriptionNotes } from "@/lib/payments/marker";
import { cancelPlan, changePlan } from "@/lib/billing/manage";
import {
  checkCheckoutReport,
  startSubscription,
  subscriptionIsLive,
} from "@/lib/billing/subscribe";

type Failure = { ok: false; code: string; message: string };
const OFF: Failure = {
  ok: false,
  code: "NOT_CONFIGURED",
  message: "Billing isn't set up on this server yet.",
};
const Plan = z.enum(PAID_PLANS);
const SubId = z.string().regex(/^sub_[A-Za-z0-9]{6,40}$/);
const PayId = z.string().regex(/^pay_[A-Za-z0-9]{6,40}$/);
const Signature = z.string().regex(/^[0-9a-f]{64}$/i);

function unexpected(error: unknown): Failure {
  const denied = accessFailure(error);
  if (denied) return denied;
  console.error("Billing action failed:", error instanceof Error ? error.name : "unknown");
  return {
    ok: false,
    code: "ERROR",
    message: "Something went wrong. Nothing was charged: try again.",
  };
}

export type StartCheckout = { ok: true; options: Record<string, unknown> } | Failure;

/** Starts a subscription and returns Checkout's options for it (F16.2). */
export async function startCheckoutAction(slug: string, plan: string): Promise<StartCheckout> {
  try {
    const access = await actionAccess(slug, "owner");
    const parsed = Plan.safeParse(plan);
    if (!parsed.success)
      return { ok: false, code: "NOT_FOUND", message: "That plan isn't offered." };
    const deps = appBillingDeps();
    if (!deps) return OFF;
    if (!(await withinLimit(SUBSCRIBE_LIMIT, access.tenantId))) {
      return {
        ok: false,
        code: "LIMITED",
        message: "That's a few tries in an hour. Nothing was charged: try again later.",
      };
    }
    const r = await startSubscription(deps, { tenantId: access.tenantId, plan: parsed.data });
    if (!r.ok) return r;
    return {
      ok: true,
      options: {
        key: r.keyId,
        subscription_id: r.subscriptionId,
        name: "Slatehour",
        description: `${PLAN_LIMITS[parsed.data].label} plan, monthly (test mode)`,
        // Fictional, like the deposit prefill (F9.9): no real person's details reach Razorpay.
        prefill: { name: "Demo Owner", email: "owner@example.com", contact: "+15125550123" },
        notes: subscriptionNotes(access.tenantId, parsed.data, null),
      },
    };
  } catch (error) {
    return unexpected(error);
  }
}

/** Checkout's success: the signature is checked, nothing else changes (F16.9). */
export async function reportCheckoutAction(
  slug: string,
  input: { subscriptionId: string; paymentId: string; signature: string },
): Promise<{ ok: true } | Failure> {
  try {
    const access = await actionAccess(slug, "owner");
    const deps = appBillingDeps();
    if (!deps) return OFF;
    if (
      !SubId.safeParse(input.subscriptionId).success ||
      !PayId.safeParse(input.paymentId).success ||
      !Signature.safeParse(input.signature).success
    ) {
      return {
        ok: false,
        code: "BAD_SIGNATURE",
        message:
          "Razorpay's reply didn't check out. If you were charged, it shows here once Razorpay confirms.",
      };
    }
    const good = await checkCheckoutReport(deps, { tenantId: access.tenantId, ...input });
    return good
      ? { ok: true }
      : {
          ok: false,
          code: "BAD_SIGNATURE",
          message:
            "Razorpay's reply didn't check out. If you were charged, it shows here once Razorpay confirms.",
        };
  } catch (error) {
    return unexpected(error);
  }
}

/** Polled after Checkout: "live" once the webhook has made this subscription current and active. */
export async function subscriptionStateAction(
  slug: string,
  subscriptionId: string,
): Promise<"live" | "waiting" | null> {
  try {
    const access = await actionAccess(slug, "owner");
    if (!SubId.safeParse(subscriptionId).success) return null;
    const live = await withTenant(access.tenantId, (tx) =>
      subscriptionIsLive(tx, access.tenantId, subscriptionId),
    );
    return live ? "live" : "waiting";
  } catch {
    return null;
  }
}

export type ChangeState = { ok: true; message: string } | Failure;

/** Changes plan at Razorpay (F16.4). UPDATE_REFUSED means: offer a new subscription. */
export async function changePlanAction(slug: string, plan: string): Promise<ChangeState> {
  try {
    const access = await actionAccess(slug, "owner");
    const parsed = Plan.safeParse(plan);
    if (!parsed.success)
      return { ok: false, code: "NOT_FOUND", message: "That plan isn't offered." };
    const deps = appBillingDeps();
    if (!deps) return OFF;
    const r = await changePlan(deps, { tenantId: access.tenantId, plan: parsed.data });
    if (!r.ok) return r;
    const { label } = PLAN_LIMITS[parsed.data];
    if (r.when === "now") {
      return { ok: true, message: `Changing to ${label}. It shows here once Razorpay confirms.` };
    }
    return {
      ok: true,
      message: r.at
        ? `You move to ${label} on ${fullDate(r.at, await zoneOf(access.tenantId))}.`
        : `You move to ${label} at the end of the paid month.`,
    };
  } catch (error) {
    return unexpected(error);
  }
}

/** Cancels at the end of the paid month (F16.5). */
export async function cancelPlanAction(slug: string): Promise<ChangeState> {
  try {
    const access = await actionAccess(slug, "owner");
    const deps = appBillingDeps();
    if (!deps) return OFF;
    const r = await cancelPlan(deps, access.tenantId);
    if (!r.ok) return r;
    return {
      ok: true,
      message: r.until
        ? `Canceled. Your plan runs until ${fullDate(r.until, await zoneOf(access.tenantId))}.`
        : "Canceled. You move to Starter once Razorpay confirms.",
    };
  } catch (error) {
    return unexpected(error);
  }
}

const zoneOf = async (tenantId: string) =>
  (await withTenant(tenantId, (tx) => tenantFacts(tx, tenantId))).timezone;
