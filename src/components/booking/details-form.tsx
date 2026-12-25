"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { ErrorSummary, type SummaryError } from "@/components/ui/error-summary";
import { FormProblem } from "@/components/ui/form-problem";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { BookState } from "@/app/b/[slug]/details/actions";
import { cn } from "@/lib/cn";
import { formatCents } from "@/lib/money";
import { NOTE_MAX, type FieldName } from "@/lib/public/booking-form";
import { clockOf, longDateOf } from "@/lib/public/slot-format";
import { JUST_TAKEN_MS } from "./slot-grid";
import { rememberTaken } from "./taken-times";

const LABELS: Record<FieldName, string> = {
  firstName: "First name",
  lastName: "Last name",
  email: "Email",
  phone: "Phone",
  note: "Note",
};

export type DetailsFormProps = {
  slug: string;
  serviceId: string;
  staffId: string;
  start: string;
  tz?: string;
  tenantZone: string;
  zoneLabel: string;
  noteHint: string;
  depositCents: number;
  /** Razorpay is configured: a deposit is paid on the next page (PRD F9). */
  depositsOnline?: boolean;
  pickerHref: string;
  action: (state: BookState, form: FormData) => Promise<BookState>;
};

/**
 * Name, email, phone and note (PRD F6.4). Checked on the server; problems come back as an error
 * summary at the top and a message under each field. If the time went while the client typed,
 * the time is struck through, then replaced by the nearest open times (F6.5).
 */
export function DetailsForm(props: DetailsFormProps) {
  const [state, formAction, pending] = useActionState(props.action, { status: "idle" });
  const [chosen, setChosen] = useState<{ attempt: number; start: string } | null>(null);
  const [settled, setSettled] = useState(0);
  const takenHeading = useRef<HTMLHeadingElement>(null);

  const attempt = state.status === "idle" ? 0 : state.attempt;
  const values = state.status === "idle" ? {} : state.values;
  const fieldErrors = state.status === "invalid" ? state.fieldErrors : {};
  const taken = state.status === "taken" ? state : null;
  const start = chosen?.attempt === attempt ? chosen.start : taken ? undefined : props.start;
  // The struck-through time shows for a moment, then makes way for the alternatives.
  const showStruck = taken !== null && settled !== attempt;

  useEffect(() => {
    if (!taken) return;
    rememberTaken({
      slug: props.slug,
      serviceId: props.serviceId,
      staffId: props.staffId,
      start: taken.takenStart,
    });
    // Focus goes to the news, as it does to the error summary.
    takenHeading.current?.focus();
    const timer = window.setTimeout(() => setSettled(taken.attempt), JUST_TAKEN_MS);
    return () => window.clearTimeout(timer);
  }, [taken, props.slug, props.serviceId, props.staffId]);

  const summary: SummaryError[] = (Object.keys(LABELS) as FieldName[])
    .filter((name) => fieldErrors[name])
    .map((name) => ({ id: name, message: fieldErrors[name]! }));

  const field = (name: FieldName) => ({
    id: name,
    name,
    label: LABELS[name],
    error: fieldErrors[name],
    defaultValue: values[name] ?? "",
  });

  return (
    <form action={formAction} noValidate className="flex flex-col gap-6" key={attempt}>
      <ErrorSummary errors={summary} attempt={attempt} />

      {state.status === "error" || state.status === "limited" ? (
        <FormProblem on={state}>
          {state.status === "error"
            ? state.message
            : "That's a lot of booking attempts from here in the last hour. Please wait a while, or call us to book."}
        </FormProblem>
      ) : null}

      {taken ? (
        <section
          aria-labelledby="taken-title"
          className="flex flex-col gap-4 border-l-3 border-warning bg-warning-wash px-4 py-4"
        >
          <h2
            id="taken-title"
            ref={takenHeading}
            tabIndex={-1}
            className="focus-ring text-base font-medium"
          >
            That time was just booked. Here are the nearest open times.
          </h2>
          {showStruck ? (
            <p className="num text-ink-muted">
              <span className="line-through decoration-1">
                {longDateOf(taken.takenStart, props.tenantZone)},{" "}
                {clockOf(taken.takenStart, props.tenantZone)}
              </span>{" "}
              <span>is taken.</span>
            </p>
          ) : null}
          {taken.alternatives.length > 0 ? (
            <div role="radiogroup" aria-labelledby="taken-title" className="flex flex-col gap-2">
              {taken.alternatives.map((a) => {
                const checked = start === a.start;
                return (
                  <label
                    key={a.start}
                    className={cn(
                      "num flex min-h-12 cursor-pointer items-center gap-3 rounded-sm border px-4 text-base",
                      checked
                        ? "border-accent bg-accent text-on-dark"
                        : "border-border-input bg-paper-raised hover:border-ink",
                    )}
                  >
                    <input
                      type="radio"
                      name="alternative"
                      value={a.start}
                      checked={checked}
                      onChange={() => setChosen({ attempt, start: a.start })}
                      className="focus-ring size-4 accent-current"
                    />
                    <span>
                      {longDateOf(a.start, props.tenantZone)}, {clockOf(a.start, props.tenantZone)}
                    </span>
                    {props.staffId === "any" ? null : (
                      <span className={checked ? "" : "text-ink-muted"}>with {a.staffName}</span>
                    )}
                  </label>
                );
              })}
            </div>
          ) : (
            <p>There are no open times close to it.</p>
          )}
          <a
            href={props.pickerHref}
            className="self-start text-sm text-accent underline underline-offset-4 hover:text-accent-deep"
          >
            Choose another time
          </a>
        </section>
      ) : null}

      <input type="hidden" name="serviceId" value={props.serviceId} />
      <input type="hidden" name="staffId" value={props.staffId} />
      <input type="hidden" name="start" value={start ?? ""} />
      {props.tz ? <input type="hidden" name="tz" value={props.tz} /> : null}

      <div className="grid gap-6 sm:grid-cols-2">
        <Input {...field("firstName")} autoComplete="given-name" required />
        <Input {...field("lastName")} autoComplete="family-name" required />
      </div>
      <Input
        {...field("email")}
        type="email"
        autoComplete="email"
        inputMode="email"
        spellCheck={false}
        required
        hint="Your confirmation goes to the demo outbox, not to this address."
      />
      <Input
        {...field("phone")}
        type="tel"
        autoComplete="tel-national"
        inputMode="tel"
        label="Phone (optional)"
        hint="US number, for example (512) 555-0142."
      />
      <Textarea
        {...field("note")}
        label="Note (optional)"
        maxLength={NOTE_MAX}
        hint={props.noteHint}
      />

      {props.depositCents > 0 ? (
        <div className="flex flex-col gap-1 border-t border-rule pt-4 text-sm">
          {props.depositsOnline ? (
            <>
              <p className="num">Deposit {formatCents(props.depositCents)}: paid next, by card.</p>
              <p className="text-ink-muted">
                We hold your time for 30 minutes while you pay in a Razorpay window. Demo: no real
                payments; the next page gives a test card.
              </p>
            </>
          ) : (
            <>
              <p className="num">Deposit {formatCents(props.depositCents)}: not charged.</p>
              <p className="text-ink-muted">
                Demo: no real payments. Online deposits aren&apos;t switched on in this demo yet, so
                your booking is confirmed without one.
              </p>
            </>
          )}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-4">
        <Button
          type="submit"
          variant="primary"
          loading={pending}
          disabled={taken !== null && !start}
        >
          {props.depositsOnline && props.depositCents > 0
            ? "Continue to payment"
            : taken
              ? "Book this time"
              : "Book appointment"}
        </Button>
        <a href={props.pickerHref} className={buttonClasses("quiet", "md")}>
          Change time
        </a>
      </div>
    </form>
  );
}
