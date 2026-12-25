"use client";

import { ErrorState } from "@/components/ui/error-state";
import { PayPanel } from "@/components/booking/pay-panel";

import { useMemo, useState } from "react";
import { DateStrip, type StripDay } from "@/components/booking/date-strip";
import { CancelForm, RescheduleForm } from "@/components/booking/manage-forms";
import type { ManageState } from "@/app/b/[slug]/m/[token]/actions";
import { SlotGrid } from "@/components/booking/slot-grid";
import { StaffChooser } from "@/components/booking/staff-chooser";
import { BookingPanelBody } from "@/components/dashboard/booking-panel-body";
import { NewBookingForm } from "@/components/dashboard/new-booking-form";
import { SidePanel } from "@/components/dashboard/side-panel";
import { Button } from "@/components/ui/button";
import { Dialog, DialogCancel } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ToastProvider, useToast } from "@/components/ui/toast";
import { formatClock } from "@/lib/clock";
import { formatCents } from "@/lib/money";
import {
  appointmentFor,
  bookingById,
  closedWeekdays,
  DEMO_TODAY,
  dateLabel,
  daysFrom,
  endTime,
  flows,
  serviceById,
  staffById,
  tenants,
  type TenantKey,
} from "@/lib/demo/fixtures";

export function SwitchDemo() {
  return (
    <div className="flex flex-col divide-y divide-rule border-y border-rule">
      <Switch
        id="sg-sw-1"
        label="Take deposits online"
        hint="Color services only."
        defaultChecked
      />
      <Switch id="sg-sw-2" label="Show staff photos" hint="Off: monogram tiles instead." />
      <Switch id="sg-sw-3" label="Focus" preview="focus" />
      <Switch id="sg-sw-4" label="SMS reminders (not in this demo)" disabled />
      <Switch id="sg-sw-5" label="Disabled, on" disabled defaultChecked />
    </div>
  );
}

export function TextareaDemo() {
  return (
    <Textarea
      id="sg-note"
      label="Note for your stylist"
      hint="Please don't include medical details."
      maxLength={280}
      defaultValue="Growing out my bangs, would like to keep some length."
      rows={3}
    />
  );
}

/** Staff chooser, date strip and slot grid for one tenant, wired together with local state only. */
export function TimePickerDemo({ tenant }: { tenant: TenantKey }) {
  const t = tenants[tenant];
  const days: StripDay[] = useMemo(
    () =>
      // Starts the day before the demo day so the "past" state shows.
      daysFrom("2026-05-11", 14).map((d) => ({
        ...d,
        today: d.iso === DEMO_TODAY,
        state:
          d.iso < DEMO_TODAY
            ? "past"
            : closedWeekdays[tenant].includes(d.isoWeekday)
              ? "no-times"
              : "open",
      })),
    [tenant],
  );
  const flow = flows[tenant];
  const [day, setDay] = useState(flow.date);
  const [slot, setSlot] = useState<string | undefined>(flow.selected.time);
  const [taken, setTaken] = useState<string[]>([]);
  const selected = days.find((d) => d.iso === day)!;
  const selectedLabel = `${selected.weekdayLong}, ${selected.monthLong} ${selected.day}`;
  // staffById throws on an unknown id: no fallback name to hide a mismatch.
  const staff = flow.chooserStaffIds.map((id) => {
    const p = staffById(tenant, id);
    return {
      id: p.id,
      name: p.name,
      initial: p.initial,
      credentials: p.credentials,
      note: p.note,
      disabled: flow.fullyBookedStaffIds.includes(id),
    };
  });
  const slots = flow.slots.map((s) => {
    const p = staffById(tenant, s.staffId);
    return { time: s.time, label: formatClock(s.time), staffInitial: p.initial, staffName: p.name };
  });
  const victim = slots.find((s) => s.time >= "11:00" && s.time !== slot)?.time;

  return (
    <div className="flex flex-col gap-6">
      <StaffChooser staff={staff} />
      <div className="flex flex-col gap-2">
        <DateStrip days={days} value={day} onChange={setDay} label={`Choose a day at ${t.name}`} />
        <p className="text-sm text-ink-muted">
          Times in {t.zoneLabel} ({t.zoneCity})
        </p>
      </div>
      {day === flow.date ? (
        <SlotGrid
          key={`${day}-${taken.join()}`}
          idPrefix={`sg-${tenant}`}
          slots={slots}
          dateLabel={selectedLabel}
          zoneLabel={t.zoneLabel}
          value={slot}
          onChange={setSlot}
          showStaff
          justTaken={taken}
        />
      ) : (
        // The sample only has times for one day; the time picker gets real days from the engine.
        <p className="border-y border-rule py-6 text-sm text-ink-muted">
          This sample only has times for {dateLabel(flow.date, "long")}.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3 border-t border-rule pt-4">
        <Button
          size="sm"
          variant="secondary"
          disabled={!victim || taken.length > 0}
          onClick={() => victim && setTaken([victim])}
        >
          Show a time being taken
        </Button>
        {taken.length > 0 ? (
          <Button size="sm" variant="quiet" onClick={() => setTaken([])}>
            Reset slots
          </Button>
        ) : null}
        <span className="text-xs text-ink-muted">
          Struck through, fades over 250ms, gone after 2 s.
        </span>
      </div>
    </div>
  );
}

const juniperCard = appointmentFor("juniper-row");
const CANCEL_DESCRIPTION = `${juniperCard.serviceName} with ${juniperCard.staffName}, ${juniperCard.dateLabel} at ${juniperCard.timeLabel}. Your ${formatCents(juniperCard.depositCents)} deposit is refunded in full.`;

export function DialogDemo() {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | undefined>();
  return (
    <Dialog
      trigger={<Button variant="danger">Open the cancel dialog</Button>}
      title="Cancel this appointment?"
      description={CANCEL_DESCRIPTION}
      error={error}
      footer={
        <>
          <DialogCancel />
          <Button
            variant="danger"
            loading={submitting}
            onClick={() => {
              setSubmitting(true);
              setError(undefined);
              setTimeout(() => {
                setSubmitting(false);
                setError("We couldn't save that just now. Nothing was canceled. Please try again.");
              }, 1200);
            }}
          >
            Cancel appointment
          </Button>
        </>
      }
    />
  );
}

function ToastButtons() {
  const toast = useToast();
  return (
    <div className="flex flex-wrap gap-3">
      <Button
        variant="secondary"
        size="sm"
        onClick={() => toast("success", "Booking marked completed.")}
      >
        Show success toast
      </Button>
      <Button
        variant="secondary"
        size="sm"
        onClick={() =>
          toast("error", "Couldn't save the break. It overlaps another one on Tuesday.")
        }
      >
        Show error toast
      </Button>
    </div>
  );
}

export function ToastDemo() {
  return (
    <ToastProvider>
      <ToastButtons />
    </ToastProvider>
  );
}

/** The side panel opens on Marcus Bell's cut, in progress at 11:20. */
const panelBooking = bookingById("b-marcus");

export function SidePanelDemo() {
  const b = panelBooking;
  return (
    <SidePanel
      trigger={<Button variant="secondary">Open the side panel</Button>}
      title={`${b.client}, ${formatClock(b.start)}`}
    >
      <BookingPanelBody
        booking={{
          client: b.client,
          email: b.email,
          service: serviceById(b.tenant, b.serviceId).name,
          staff: staffById(b.tenant, b.staffId).name,
          when: `${dateLabel(b.date, "long")}, ${formatClock(b.start)} to ${formatClock(endTime(b))}`,
          status: b.status,
          deposit: b.deposit,
        }}
      />
    </SidePanel>
  );
}

const nextAttempt = (s: ManageState) => (s.status === "idle" ? 0 : s.attempt) + 1;

/** The cancel form; submitting shows the "too late" answer instead of canceling anything. */
export function CancelFormDemo() {
  return (
    <CancelForm
      keepHref="#booking"
      action={async (s) => ({
        status: "error",
        attempt: nextAttempt(s),
        message: "It's too late to change this online. Please call us.",
      })}
    />
  );
}

/** The reschedule confirm; submitting shows the "just booked" answer with nearest times. */
export function RescheduleFormDemo() {
  return (
    <RescheduleForm
      staffId="sg-dana"
      start="2026-05-21T15:30:00.000Z"
      zone="America/Chicago"
      slug="styleguide"
      serviceId="sg-cut"
      confirmPath="#booking"
      pickerHref="#booking"
      action={async (s) => ({
        status: "taken",
        attempt: nextAttempt(s),
        takenStart: "2026-05-21T15:30:00.000Z",
        alternatives: ["15:15", "15:45", "16:00"].map((t) => ({
          start: `2026-05-21T${t}:00.000Z`,
          staffId: "sg-dana",
          staffName: "Dana",
        })),
      })}
    />
  );
}

/** The pay panel in one of its phases, without Razorpay (the buttons do nothing here). */
export function PayPanelDemo(props: {
  amountLabel: string;
  phase: "idle" | "confirming" | "slow";
}) {
  return (
    <PayPanel
      amountLabel={props.amountLabel}
      confirmedHref="#"
      preview={props.phase}
      start={async () => ({ ok: false, message: "Styleguide only." })}
      report={async () => ({ ok: false, message: "Styleguide only." })}
      status={async () => null}
    />
  );
}

/** The new-booking form as the side panel shows it; booking from /styleguide does nothing. */
export function NewBookingDemo(
  props: Omit<Parameters<typeof NewBookingForm>[0], "onBooked" | "slug">,
) {
  return <NewBookingForm {...props} slug="styleguide" onBooked={() => {}} />;
}

/** The error state needs a function for "Try again", so its specimen lives in the browser. */
export function ErrorDemo() {
  return (
    <ErrorState
      headingLevel="h4"
      onRetry={() => {}}
      way={
        <a
          href="#feedback"
          className="inline-flex min-h-12 items-center text-accent underline underline-offset-4"
        >
          Go to the booking page
        </a>
      }
    />
  );
}
