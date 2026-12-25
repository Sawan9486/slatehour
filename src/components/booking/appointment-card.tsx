import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { formatCents } from "@/lib/money";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Calendar, CreditCard } from "@/components/ui/icons";
import { keepTail } from "@/components/ui/keep";
import { DEMO_TEST_CARD } from "@/lib/payments/checkout";

export type AppointmentCardState = "confirmed" | "pending_payment" | "canceled";

export type AppointmentCardProps = {
  state: AppointmentCardState;
  tenantName: string;
  dateLabel: string;
  timeLabel: string;
  zoneLabel: string;
  serviceName: string;
  staffName: string;
  address: string;
  depositCents?: number;
  /** "10:42 AM": when the pending hold runs out. */
  holdUntil?: string;
  /** manage: null on the manage page itself, where the link would point at the same page. */
  links?: { calendar: string; manage: string | null; emails: string; bookAgain: string };
  /** Replaces the pay button, e.g. a real Checkout trigger. */
  payAction?: ReactNode;
  /** The same time in the client's own zone, when they chose to see it (F20). */
  localTimeLabel?: string;
  /** Short lines under the details, e.g. that no deposit was taken. */
  notes?: ReactNode;
};

/**
 * The appointment card: a white card, "Appointment" in small caps, the date set large, and a
 * stub (right on desktop, bottom on mobile) behind a dashed rule holding the actions.
 */
export function AppointmentCard(props: AppointmentCardProps) {
  const {
    state,
    dateLabel,
    timeLabel,
    zoneLabel,
    serviceName,
    staffName,
    address,
    tenantName,
    localTimeLabel,
    notes,
  } = props;
  // Lays out by its own width (container query), so it works full-width and in a half column.
  return (
    <div className="@container">
      <article
        aria-label={`Appointment at ${tenantName}`}
        className="relative grid overflow-hidden bg-paper-raised shadow-1 @min-[560px]:grid-cols-[1fr_240px]"
      >
        <div
          className={cn(
            "flex min-w-0 flex-col gap-4 p-6 @min-[560px]:p-8",
            state === "canceled" && "text-ink-muted",
          )}
        >
          <div className="flex items-center justify-between gap-4">
            <p className="small-caps text-sm font-medium text-ink-muted">Appointment</p>
            {state === "pending_payment" ? <Badge tone="warning">Pending payment</Badge> : null}
            {state === "confirmed" ? <Badge tone="success">Confirmed</Badge> : null}
          </div>
          <p
            className={cn(
              "font-display text-2xl",
              state === "canceled" && "line-through decoration-1",
            )}
          >
            {keepTail(dateLabel)}
          </p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-base">
            <dt className="text-ink-muted">Time</dt>
            <dd className="num">
              {timeLabel} <span className="text-ink-muted">{zoneLabel}</span>
              {localTimeLabel ? (
                <span className="block text-sm text-ink-muted">{localTimeLabel}</span>
              ) : null}
            </dd>
            <dt className="text-ink-muted">Service</dt>
            <dd>{serviceName}</dd>
            <dt className="text-ink-muted">With</dt>
            <dd>{staffName}</dd>
            <dt className="text-ink-muted">Where</dt>
            <dd>{address}</dd>
          </dl>
          {notes ? <div className="flex flex-col gap-1 text-sm text-ink-muted">{notes}</div> : null}
          {state === "canceled" ? (
            // The stamp: mark, set at an angle, in the display face. Sentence case, not caps.
            <p
              aria-hidden="true"
              className="pointer-events-none absolute top-6 right-6 rotate-[-8deg] border-2 border-mark px-3 font-stamp text-xl text-mark"
            >
              Canceled
            </p>
          ) : null}
          {state === "canceled" ? <p className="sr-only">This appointment is canceled.</p> : null}
        </div>
        <Stub {...props} />
      </article>
    </div>
  );
}

function Stub({ state, depositCents = 0, holdUntil, links, payAction }: AppointmentCardProps) {
  const l = links ?? { calendar: "#", manage: "#", emails: "#", bookAgain: "#" };
  return (
    <div className="flex flex-col justify-center gap-3 border-t border-dashed border-border-input bg-paper p-6 @min-[560px]:border-t-0 @min-[560px]:border-l">
      {state === "confirmed" ? (
        <>
          <a href={l.calendar} className={buttonClasses("secondary", "md", "w-full")}>
            <Icon icon={Calendar} size={20} />
            Add to calendar
          </a>
          {l.manage ? (
            <a href={l.manage} className={buttonClasses("quiet", "md", "justify-start")}>
              Manage booking
            </a>
          ) : null}
          <a href={l.emails} className={buttonClasses("quiet", "md", "justify-start text-sm")}>
            See the confirmation email
          </a>
        </>
      ) : null}
      {state === "pending_payment" ? (
        <>
          <p className="text-sm text-ink-muted">Deposit due now</p>
          <p className="num font-display text-3xl">{formatCents(depositCents)}</p>
          <p className="text-sm">We&apos;re holding this time until {holdUntil}.</p>
          {payAction ?? (
            <>
              <a href="#pay" className={buttonClasses("primary", "md", "w-full")}>
                <Icon icon={CreditCard} size={20} />
                Pay {formatCents(depositCents)} deposit
              </a>
              <PayNotes />
            </>
          )}
        </>
      ) : null}
      {state === "canceled" ? (
        <>
          <p className="text-sm text-ink-muted">This time is free again.</p>
          <a href={l.bookAgain} className={buttonClasses("secondary", "md", "w-full")}>
            Book another time
          </a>
        </>
      ) : null}
    </div>
  );
}

/** The Razorpay note and the demo card line, under the pay button (DESIGN.md, pay page). */
export function PayNotes() {
  return (
    <>
      <p className="text-xs text-ink-muted">A Razorpay window will open for the payment.</p>
      <p className="text-xs text-ink-muted">
        Demo: no real payments. Use test card{" "}
        <span className="num whitespace-nowrap">{DEMO_TEST_CARD}</span>, any future date, any CVV.
        On the test bank page, press Success (or Failure, to see a declined payment).
      </p>
    </>
  );
}
