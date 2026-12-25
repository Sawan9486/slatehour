"use client";

// Subscribe to a plan in Razorpay Checkout (PRD F16.2). On success the signature goes to the
// server, then the page waits up to 20 seconds for the webhook to make the subscription live; the
// plan never changes from this side (F16.9).

import { useEffect, useRef, useState } from "react";
import {
  reportCheckoutAction,
  startCheckoutAction,
  subscriptionStateAction,
} from "@/app/dashboard/[slug]/billing/actions";
import { buttonClasses } from "@/components/ui/button";
import { Keep } from "@/components/ui/keep";
import { loadCheckout } from "@/components/payments/load-checkout";

type Phase = "idle" | "opening" | "confirming" | "slow";
type RazorpayResponse = {
  razorpay_payment_id: string;
  razorpay_subscription_id: string;
  razorpay_signature: string;
};

const POLL_MS = 2000;
const POLL_FOR_MS = 20_000;

export function SubscribeButton({
  slug,
  plan,
  label,
  variant = "primary",
  disabled = false,
  describedBy,
  preview,
}: {
  slug: string;
  plan: "studio" | "practice";
  label: string;
  variant?: "primary" | "secondary";
  disabled?: boolean;
  describedBy?: string;
  /** Styleguide only. */
  preview?: Phase;
}) {
  const [phase, setPhase] = useState<Phase>(preview ?? "idle");
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  function poll(subscriptionId: string, until: number) {
    timer.current = setTimeout(async () => {
      const state = await subscriptionStateAction(slug, subscriptionId).catch(() => null);
      if (state === "live") return window.location.reload();
      if (Date.now() >= until) setPhase("slow");
      else poll(subscriptionId, until);
    }, POLL_MS);
  }

  async function start() {
    if (preview) return;
    setMessage(null);
    setPhase("opening");
    const started = await startCheckoutAction(slug, plan).catch(() => null);
    if (!started?.ok) {
      setPhase("idle");
      setMessage(started?.message ?? "Something went wrong. Nothing was charged: try again.");
      return;
    }
    let Razorpay;
    try {
      Razorpay = await loadCheckout();
    } catch {
      setPhase("idle");
      setMessage("The Razorpay window couldn't load. Check your connection and try again.");
      return;
    }
    const subscriptionId = String(started.options.subscription_id);
    const checkout = new Razorpay({
      ...started.options,
      handler: async (r: RazorpayResponse) => {
        setPhase("confirming");
        const reported = await reportCheckoutAction(slug, {
          subscriptionId,
          paymentId: r.razorpay_payment_id,
          signature: r.razorpay_signature,
        }).catch(() => null);
        if (!reported?.ok) {
          setPhase("slow");
          setMessage(reported?.message ?? null);
          return;
        }
        poll(subscriptionId, Date.now() + POLL_FOR_MS);
      },
      modal: { ondismiss: () => setPhase((p) => (p === "opening" ? "idle" : p)) },
    });
    checkout.on("payment.failed", () =>
      setMessage("That card didn't go through. Nothing changed: you can try again."),
    );
    checkout.open();
  }

  if (phase === "confirming" || phase === "slow") {
    return (
      <div role="status" aria-live="polite" className="flex flex-col gap-1">
        <p className="font-medium">
          {phase === "confirming" ? (
            <>
              Confirming <Keep>with Razorpay…</Keep>
            </>
          ) : (
            <>
              Still waiting to hear <Keep>from Razorpay.</Keep>
            </>
          )}
        </p>
        <p className="text-sm text-ink-muted">
          {phase === "confirming"
            ? "This takes a few seconds. Please keep this page open."
            : (message ??
              "Your plan changes here as soon as Razorpay tells us. Reload in a minute.")}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={start}
        disabled={disabled || phase === "opening"}
        aria-busy={phase === "opening"}
        aria-describedby={describedBy}
        className={buttonClasses(variant, "md", "w-full")}
      >
        {label}
      </button>
      {message ? (
        <p role="alert" className="text-sm text-error">
          {message}
        </p>
      ) : null}
    </div>
  );
}
