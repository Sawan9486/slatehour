"use client";

// The pay button and what follows it (PRD F9.3, F9.4). Opens Razorpay Checkout over the page on
// the booking's own order; on success sends the signature to the server, then shows
// "Confirming your payment…" and polls every 2 seconds for up to 20. Only the order.paid webhook
// confirms a booking; this never does.

import { useEffect, useRef, useState } from "react";
import {
  loadCheckout,
  type CheckoutOptions,
  type RazorpayConstructor,
} from "@/components/payments/load-checkout";
import { useEarly } from "@/components/early/use-early";
import { buttonClasses } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { CreditCard } from "@/components/ui/icons";
import { Keep } from "@/components/ui/keep";
import { PayNotes } from "./appointment-card";

type StartResult = { ok: true; options: CheckoutOptions } | { ok: false; message: string };
type ReportResult = { ok: true } | { ok: false; message: string };
type PayState = "pay" | "confirmed" | "refunded_taken" | "refunded_canceled" | "hold_over";

export type PayPanelProps = {
  amountLabel: string;
  confirmedHref: string;
  start: () => Promise<StartResult>;
  report: (input: {
    paymentId: string;
    orderId: string;
    signature: string;
  }) => Promise<ReportResult>;
  status: () => Promise<PayState | null>;
  /** Styleguide only: show this phase without Razorpay. */
  preview?: Phase;
};

type Phase = "idle" | "opening" | "confirming" | "slow";

type RazorpayResponse = {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
};
const POLL_MS = 2000;
const POLL_FOR_MS = 20_000;

export function PayPanel(props: PayPanelProps) {
  const [phase, setPhase] = useState<Phase>(props.preview ?? "idle");
  const [message, setMessage] = useState<string | null>(null);
  const early = useEarly("pay");
  const polling = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (polling.current) clearTimeout(polling.current);
    },
    [],
  );

  function poll(until: number) {
    polling.current = setTimeout(async () => {
      const state = await props.status().catch(() => null);
      if (state === "confirmed") {
        window.location.assign(props.confirmedHref);
        return;
      }
      if (state && state !== "pay") {
        // Refunded or over: the page explains it.
        window.location.reload();
        return;
      }
      if (Date.now() >= until) setPhase("slow");
      else poll(until);
    }, POLL_MS);
  }

  async function pay() {
    if (props.preview) return;
    setMessage(null);
    setPhase("opening");
    const started = await props.start().catch(() => null);
    if (!started?.ok) {
      setPhase("idle");
      setMessage(
        started?.message ?? "Something went wrong. We're still holding your time: try again.",
      );
      return;
    }
    let Razorpay: RazorpayConstructor;
    try {
      Razorpay = await loadCheckout();
    } catch {
      setPhase("idle");
      setMessage("The Razorpay window couldn't load. Check your connection and try again.");
      return;
    }
    const checkout = new Razorpay({
      ...started.options,
      handler: async (r: RazorpayResponse) => {
        setPhase("confirming");
        const reported = await props
          .report({
            paymentId: r.razorpay_payment_id,
            orderId: r.razorpay_order_id,
            signature: r.razorpay_signature,
          })
          .catch(() => null);
        if (!reported?.ok) {
          setPhase("slow");
          setMessage(reported?.message ?? null);
          return;
        }
        poll(Date.now() + POLL_FOR_MS);
      },
      modal: {
        // Closing the window keeps the hold (F9.3): the button works again.
        ondismiss: () => setPhase((p) => (p === "opening" ? "idle" : p)),
      },
    });
    checkout.on("payment.failed", () => {
      setMessage(
        "That payment didn't go through. We're still holding your time: you can try again.",
      );
    });
    checkout.open();
  }

  if (phase === "confirming" || phase === "slow") {
    return (
      <div role="status" aria-live="polite" className="flex flex-col gap-2">
        {phase === "confirming" ? (
          <>
            <p className="font-medium">
              Confirming <Keep>your payment…</Keep>
            </p>
            <p className="text-sm text-ink-muted">
              This takes a few seconds. Please keep this page open.
            </p>
          </>
        ) : (
          <>
            <p className="font-medium">
              Still waiting to hear <Keep>from Razorpay.</Keep>
            </p>
            <p className="text-sm">
              {message ??
                "If your payment went through, your booking confirms as soon as Razorpay tells us. Reload this page in a minute."}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className={buttonClasses("secondary", "md", "w-full")}
            >
              Check again
            </button>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        {...early}
        onClick={(e) => {
          e.preventDefault();
          void pay();
        }}
        disabled={phase === "opening"}
        aria-busy={phase === "opening"}
        className={buttonClasses("primary", "md", "w-full")}
      >
        <Icon icon={CreditCard} size={20} />
        Pay {props.amountLabel} deposit
      </button>
      {message ? (
        <p role="alert" className="text-sm text-error">
          {message}
        </p>
      ) : null}
      <PayNotes />
    </div>
  );
}
