"use client";

// The email field of "Find my booking" (PRD F21). The answer is one fixed sentence: it never says
// whether the address has bookings.

import { useActionState } from "react";
import { useEarly } from "@/components/early/use-early";
import type { FindState } from "@/app/b/[slug]/find/actions";
import { submitKeeping } from "@/components/dashboard/submit-keeping";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const PROBLEM = {
  limited: "That's a few requests in an hour. Please try again later, or call us.",
  error: "Something went wrong. Please try again.",
} as const;

export function FindForm({
  action,
  demo,
  preview = null,
}: {
  action: (previous: FindState, form: FormData) => Promise<FindState>;
  /** Demo mode: say where the email really goes. */
  demo: boolean;
  /** Styleguide only: show this answer. */
  preview?: FindState;
}) {
  const early = useEarly("form");
  const [state, dispatch, pending] = useActionState(action, preview);

  if (state?.answer === "sent") {
    return (
      <div role="status" className="flex flex-col gap-3">
        <p className="text-md">If we have bookings for that email, we&apos;ve sent the links.</p>
        {demo ? (
          <p className="text-sm text-ink-muted">
            Demo: no email leaves this site. If there is one, it&apos;s in the outbox of the
            business&apos;s dashboard, not here, because it&apos;s about someone&apos;s bookings.
            The copy kept there doesn&apos;t carry the private links: yours is on the confirmation
            page you saw after booking.
          </p>
        ) : null}
      </div>
    );
  }
  const problem = state?.answer === "limited" || state?.answer === "error" ? state.answer : null;
  return (
    <form {...early} onSubmit={submitKeeping(dispatch)} noValidate className="flex flex-col gap-5">
      <p>Enter your email and we&apos;ll send links to your upcoming appointments.</p>
      {problem ? (
        <p role="alert" className="border-l-3 border-error bg-error-wash px-4 py-3 text-sm">
          {PROBLEM[problem]}
        </p>
      ) : null}
      <Input
        id="find-email"
        name="email"
        type="email"
        label="Email"
        hint="The one you booked with."
        autoComplete="email"
        error={
          state?.answer === "invalid"
            ? "Enter an email address, such as lena@example.com."
            : undefined
        }
        required
      />
      <Button type="submit" loading={pending} className="self-start">
        Send the links
      </Button>
    </form>
  );
}
