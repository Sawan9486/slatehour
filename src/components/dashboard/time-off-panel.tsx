"use client";

// Time off (PRD F4.3) with the conflict warning (F24): if it overlaps bookings, those are listed
// and nothing is saved until "Save anyway". Bookings are never canceled by time off.

import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import {
  addTimeOffAction,
  deleteTimeOffAction,
  type TimeOffState,
} from "@/app/dashboard/[slug]/settings-actions";
import { useEarly } from "@/components/early/use-early";
import { Button } from "@/components/ui/button";
import { FormProblem } from "@/components/ui/form-problem";
import { Checkbox } from "@/components/ui/choice";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { submitKeeping } from "./submit-keeping";
import type { TimeOffItem } from "@/lib/dashboard/schedule";
import { timeOffLabel } from "@/lib/dashboard/time-off-label";
import { clockOf, shortDateOf } from "@/lib/public/slot-format";

export function TimeOffPanel({
  slug,
  staffId,
  zone,
  today,
  upcoming,
  past,
  bookingHref,
}: {
  slug: string;
  staffId: string;
  zone: string;
  /** The business's date today, YYYY-MM-DD: the form's first suggestion. */
  today: string;
  upcoming: TimeOffItem[];
  past: TimeOffItem[];
  /** The dashboard bookings path; conflicts link to `${bookingHref}/${id}`. */
  bookingHref: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [allDay, setAllDay] = useState(true);
  const [formKey, setFormKey] = useState(0);
  const [removing, startRemove] = useTransition();
  const early = useEarly("form");
  const [state, action, pending] = useActionState<TimeOffState | null, FormData>(
    async (_prev, form) => {
      const r = await addTimeOffAction(slug, staffId, form);
      if (r.ok) {
        toast("success", r.message);
        setFormKey((k) => k + 1);
        setAllDay(true);
        router.refresh();
        return null;
      }
      return r;
    },
    null,
  );
  const errors = state && !state.ok ? (state.fieldErrors ?? {}) : {};
  const conflicts = state && !state.ok && state.code === "CONFLICTS" ? (state.conflicts ?? []) : [];

  const remove = (id: string) =>
    startRemove(async () => {
      const r = await deleteTimeOffAction(slug, staffId, id);
      toast(r.ok ? "success" : "error", r.message);
      if (r.ok) router.refresh();
    });

  return (
    <div className="flex flex-col gap-6">
      {upcoming.length === 0 ? (
        <p className="text-sm text-ink-muted">No time off coming up.</p>
      ) : (
        <ul aria-label="Time off coming up" className="flex flex-col border-y border-rule">
          {upcoming.map((t) => (
            <li
              key={t.id}
              className="flex flex-wrap items-center justify-between gap-2 border-b border-rule py-2 last:border-b-0"
            >
              <span className="flex flex-col">
                <span className="num text-sm font-medium">{timeOffLabel(t, zone)}</span>
                {t.reason ? <span className="text-sm text-ink-muted">{t.reason}</span> : null}
              </span>
              <Button
                type="button"
                size="sm"
                variant="quiet"
                disabled={removing}
                aria-label={`Remove time off, ${timeOffLabel(t, zone)}`}
                onClick={() => remove(t.id)}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}

      <form
        key={formKey}
        {...early}
        onSubmit={submitKeeping(action)}
        className="flex max-w-form flex-col gap-4"
        noValidate
      >
        <h3 className="font-medium">Add time off</h3>
        {state && !state.ok && conflicts.length === 0 ? (
          <FormProblem on={state}>{state.message}</FormProblem>
        ) : null}
        <Checkbox
          id="to-all-day"
          name="allDay"
          label="All day"
          checked={allDay}
          onChange={(e) => setAllDay(e.currentTarget.checked)}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            id="to-start-date"
            name="startDate"
            type="date"
            label={allDay ? "First day" : "Starts"}
            defaultValue={today}
            error={errors.startDate}
            required
          />
          {allDay ? null : (
            <Input
              id="to-start-time"
              name="startTime"
              type="time"
              step={300}
              label="Start time"
              defaultValue="13:00"
              error={errors.startTime}
              required
            />
          )}
          <Input
            id="to-end-date"
            name="endDate"
            type="date"
            label={allDay ? "Last day" : "Ends"}
            hint={allDay ? "The same as the first for one day." : undefined}
            defaultValue={today}
            error={errors.endDate}
            required
          />
          {allDay ? null : (
            <Input
              id="to-end-time"
              name="endTime"
              type="time"
              step={300}
              label="End time"
              defaultValue="17:00"
              error={errors.endTime}
              required
            />
          )}
        </div>
        <Input
          id="to-reason"
          name="reason"
          label="Reason (optional)"
          hint="Only the team sees this."
          maxLength={80}
          error={errors.reason}
        />

        {conflicts.length > 0 ? (
          <section
            role="alert"
            aria-labelledby="to-conflicts"
            className="flex flex-col gap-3 border-l-3 border-warning bg-warning-wash px-4 py-3"
          >
            <p id="to-conflicts" className="text-sm font-medium">
              {state && !state.ok ? state.message : null}
            </p>
            <ul className="flex flex-col gap-1 text-sm">
              {conflicts.map((c) => (
                <li key={c.id} className="num">
                  <a
                    href={`${bookingHref}/${c.id}`}
                    className="underline underline-offset-4 focus-visible:focus-ring"
                  >
                    {shortDateOf(c.startsAt, zone)}, {clockOf(c.startsAt, zone)}: {c.client},{" "}
                    {c.service}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <div className="flex flex-wrap gap-3 border-t border-rule pt-4">
          {conflicts.length > 0 ? (
            <Button type="submit" name="confirmed" value="yes" loading={pending}>
              Save anyway
            </Button>
          ) : (
            <Button type="submit" loading={pending}>
              Add time off
            </Button>
          )}
        </div>
      </form>

      {past.length > 0 ? (
        <details className="text-sm">
          <summary className="inline-flex min-h-12 cursor-pointer items-center text-ink-muted focus-visible:focus-ring md:min-h-10">
            Recent time off
          </summary>
          <ul className="flex flex-col border-y border-rule">
            {past.map((t) => (
              <li key={t.id} className="num border-b border-rule py-2 last:border-b-0">
                {timeOffLabel(t, zone)}
                {t.reason ? <span className="text-ink-muted">, {t.reason}</span> : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
