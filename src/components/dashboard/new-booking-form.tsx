"use client";

// A booking made from the calendar (PRD F13.5): who, when and what, then the client. The server
// checks the time exactly as it does for the public booking page (lib/booking/create.ts); a
// refused time comes back with the nearest open ones to pick from.

import { useActionState, useState } from "react";
import { useEarly } from "@/components/early/use-early";
import { createDashboardBooking, type CreateState } from "@/app/dashboard/[slug]/booking-actions";
import { Button } from "@/components/ui/button";
import { FormProblem } from "@/components/ui/form-problem";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatClock, fromMinutes } from "@/lib/clock";
import { submitKeeping } from "./submit-keeping";

export type ServiceOption = {
  id: string;
  name: string;
  /** "60 min, $85" */
  detail: string;
  staffIds: string[];
};

export type NewSlot = { staffId: string; date: string; minute: number };

const dateLabel = (d: string) =>
  new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date(`${d}T12:00:00Z`));

export function NewBookingForm({
  slug,
  slot,
  staff,
  services,
  dates,
  startMin,
  endMin,
  onBooked,
}: {
  slug: string;
  slot: NewSlot;
  staff: { id: string; name: string }[];
  services: ServiceOption[];
  dates: string[];
  startMin: number;
  endMin: number;
  onBooked: (bookingId: string, message: string) => void;
}) {
  const [staffId, setStaffId] = useState(slot.staffId);
  const [date, setDate] = useState(dates.includes(slot.date) ? slot.date : dates[0]!);
  const [time, setTime] = useState(fromMinutes(slot.minute));
  const offered = services.filter((s) => s.staffIds.includes(staffId));
  const [serviceId, setServiceId] = useState(offered[0]?.id ?? "");

  const early = useEarly("form");
  const [state, action, pending] = useActionState<CreateState | null, FormData>(
    async (_previous, form) => {
      const r = await createDashboardBooking(slug, form);
      if (r.ok) onBooked(r.bookingId, r.message);
      return r;
    },
    null,
  );
  const errors = state && !state.ok ? (state.fieldErrors ?? {}) : {};

  const times: { value: string; label: string }[] = [];
  for (let m = Math.floor(startMin / 15) * 15; m < endMin; m += 15) {
    times.push({ value: fromMinutes(m), label: formatClock(fromMinutes(m)) });
  }
  if (!times.some((t) => t.value === time))
    times.unshift({ value: time, label: formatClock(time) });

  return (
    <form {...early} onSubmit={submitKeeping(action)} className="flex flex-col gap-5" noValidate>
      {state && !state.ok ? (
        <FormProblem on={state} className="flex flex-col gap-3">
          <p>{state.message}</p>
          {state.alternatives && state.alternatives.length > 0 ? (
            <div className="flex flex-col gap-2">
              <p className="font-medium">Open nearby:</p>
              <ul className="flex flex-col gap-2">
                {state.alternatives.map((a) => (
                  <li key={`${a.date}-${a.time}-${a.staffId}`}>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setStaffId(a.staffId);
                        if (dates.includes(a.date)) setDate(a.date);
                        setTime(a.time);
                      }}
                    >
                      <span className="num">{a.label}</span>
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </FormProblem>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <Select
          id="nb-staff"
          name="staffId"
          label="With"
          value={staffId}
          onChange={(e) => {
            setStaffId(e.currentTarget.value);
            const next = services.filter((s) => s.staffIds.includes(e.currentTarget.value));
            if (!next.some((s) => s.id === serviceId)) setServiceId(next[0]?.id ?? "");
          }}
          options={staff.map((s) => ({ value: s.id, label: s.name }))}
          disabled={staff.length < 2}
        />
        {staff.length < 2 ? <input type="hidden" name="staffId" value={staffId} /> : null}
        <Select
          id="nb-time"
          name="time"
          label="Time"
          value={time}
          onChange={(e) => setTime(e.currentTarget.value)}
          options={times}
          error={errors.start}
          className="num"
        />
      </div>
      {dates.length > 1 ? (
        <Select
          id="nb-date"
          name="date"
          label="Day"
          value={date}
          onChange={(e) => setDate(e.currentTarget.value)}
          options={dates.map((d) => ({ value: d, label: dateLabel(d) }))}
        />
      ) : (
        <p className="text-sm">
          <span className="text-ink-muted">Day: </span>
          {dateLabel(date)}
          <input type="hidden" name="date" value={date} />
        </p>
      )}
      <Select
        id="nb-service"
        name="serviceId"
        label="Service"
        value={serviceId}
        onChange={(e) => setServiceId(e.currentTarget.value)}
        options={
          offered.length > 0
            ? offered.map((s) => ({ value: s.id, label: `${s.name} (${s.detail})` }))
            : [{ value: "", label: "No services for this person", disabled: true }]
        }
        error={errors.service}
      />

      <fieldset className="flex flex-col gap-4 border-t border-rule pt-4">
        <legend className="pt-4 text-sm font-medium">Client</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            id="nb-first"
            name="firstName"
            label="First name"
            autoComplete="off"
            error={errors.firstName}
            required
          />
          <Input
            id="nb-last"
            name="lastName"
            label="Last name"
            autoComplete="off"
            error={errors.lastName}
            required
          />
        </div>
        <Input
          id="nb-email"
          name="email"
          type="email"
          label="Email"
          hint="Their confirmation goes here (to the demo outbox in this demo)."
          autoComplete="off"
          error={errors.email}
          required
        />
        <Input
          id="nb-phone"
          name="phone"
          type="tel"
          label="Phone (optional)"
          autoComplete="off"
          error={errors.phone}
        />
        <Textarea id="nb-note" name="note" label="Note (optional)" rows={2} error={errors.note} />
      </fieldset>

      <div className="flex flex-wrap gap-3 border-t border-rule pt-4">
        <Button type="submit" loading={pending} disabled={!serviceId}>
          Book it
        </Button>
      </div>
    </form>
  );
}
