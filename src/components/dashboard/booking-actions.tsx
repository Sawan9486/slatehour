"use client";

// The side panel's actions (PRD F13.4): complete and no-show once the appointment has started,
// cancel while it's active (with the deposit spelled out first), and the full record. The server
// decides everything again; this only chooses which buttons make sense to show.

import { useState, useTransition } from "react";
import { setBookingStatus } from "@/app/dashboard/[slug]/booking-actions";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/choice";
import { Dialog, DialogCancel } from "@/components/ui/dialog";
import { REFUND_TIME } from "@/lib/booking/deposit";
import type { CalBooking } from "@/lib/dashboard/calendar";

type Props = {
  slug: string;
  booking: Pick<
    CalBooking,
    | "id"
    | "status"
    | "startIso"
    | "deposit"
    | "depositLabel"
    | "client"
    | "service"
    | "dayLabel"
    | "startLabel"
  >;
  /** The full record; left out on the record itself. */
  href?: string;
  memberRole: "owner" | "staff";
  nowMs: number;
  windowHours: number;
  onDone: (message: string) => void;
  onFailed: (message: string) => void;
};

export function BookingActions({
  slug,
  booking: b,
  href,
  memberRole,
  nowMs,
  windowHours,
  onDone,
  onFailed,
}: Props) {
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [refundLate, setRefundLate] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const startMs = new Date(b.startIso).getTime();
  const started = nowMs >= startMs;
  const active = b.status === "confirmed" || b.status === "pending_payment";
  const inPolicy = nowMs < startMs - windowHours * 3_600_000;
  const paid = b.deposit === "paid" && b.depositLabel;

  function run(action: "completed" | "no_show" | "cancel") {
    setBusy(action);
    setError(null);
    start(async () => {
      const r = await setBookingStatus(slug, {
        bookingId: b.id,
        action,
        refundLate: action === "cancel" ? refundLate : undefined,
      });
      setBusy(null);
      if (r.ok) {
        setConfirming(false);
        onDone(r.message);
      } else if (action === "cancel" && r.code !== "NOT_ACTIVE" && r.code !== "NOT_FOUND") {
        setError(r.message);
      } else {
        setConfirming(false);
        onFailed(r.message);
      }
    });
  }

  const depositLine = !paid
    ? null
    : inPolicy
      ? `The ${b.depositLabel} deposit is refunded in full. It takes ${REFUND_TIME}.`
      : memberRole === "owner"
        ? `This is inside the ${windowHours}-hour window, so the ${b.depositLabel} deposit is kept under the policy unless you refund it.`
        : `This is inside the ${windowHours}-hour window, so the ${b.depositLabel} deposit is kept under the policy. Only the owner can refund it.`;

  // A finished booking on its own record has nothing left to do here.
  if (!active && !href) return null;

  return (
    <div className="flex flex-col gap-3 border-t border-rule pt-4">
      <div className="flex flex-wrap gap-2">
        {b.status === "confirmed" && started ? (
          <>
            <Button
              size="sm"
              variant="secondary"
              loading={busy === "completed"}
              disabled={pending}
              onClick={() => run("completed")}
            >
              Mark completed
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={busy === "no_show"}
              disabled={pending}
              onClick={() => run("no_show")}
            >
              No-show
            </Button>
          </>
        ) : null}
        {active ? (
          <Button size="sm" variant="danger" disabled={pending} onClick={() => setConfirming(true)}>
            Cancel booking
          </Button>
        ) : null}
        {href ? (
          <a
            href={href}
            className="inline-flex min-h-12 items-center px-1 text-sm text-accent underline-offset-4 hover:underline focus-visible:focus-ring md:min-h-10"
          >
            Open full record
          </a>
        ) : null}
      </div>
      {b.status === "confirmed" && !started ? (
        <p className="text-sm text-ink-muted">
          Completed and no-show are here once the appointment starts.
        </p>
      ) : null}
      <Dialog
        open={confirming}
        onOpenChange={(o) => {
          setConfirming(o);
          if (!o) setError(null);
        }}
        title="Cancel this booking?"
        description={`${b.client}, ${b.service}, ${b.dayLabel} at ${b.startLabel}. The client gets a cancellation email and the time is free again.`}
        error={error}
        footer={
          <>
            <DialogCancel />
            <Button variant="danger" loading={busy === "cancel"} onClick={() => run("cancel")}>
              Cancel booking
            </Button>
          </>
        }
      >
        {depositLine ? <p className="text-sm">{depositLine}</p> : null}
        {paid && !inPolicy && memberRole === "owner" ? (
          <Checkbox
            id={`refund-${b.id}`}
            label={`Refund the ${b.depositLabel} deposit anyway`}
            checked={refundLate}
            onChange={(e) => setRefundLate(e.currentTarget.checked)}
          />
        ) : null}
      </Dialog>
    </div>
  );
}
