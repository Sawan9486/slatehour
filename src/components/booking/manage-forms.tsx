"use client";

import { useActionState, useEffect, useRef } from "react";
import type { ManageState } from "@/app/b/[slug]/m/[token]/actions";
import { Button, buttonClasses } from "@/components/ui/button";
import { FormProblem } from "@/components/ui/form-problem";
import { clockOf, longDateOf } from "@/lib/public/slot-format";
import { rememberTaken } from "./taken-times";

type Action = (state: ManageState, form: FormData) => Promise<ManageState>;

function Problem({ state }: { state: ManageState }) {
  return state.status === "error" ? <FormProblem on={state}>{state.message}</FormProblem> : null;
}

/** "Cancel this appointment?" with the one button that does it. */
export function CancelForm({ action, keepHref }: { action: Action; keepHref: string }) {
  const [state, formAction, pending] = useActionState(action, { status: "idle" });
  return (
    <form action={formAction} className="flex flex-col gap-4">
      <Problem state={state} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="danger" loading={pending}>
          Yes, cancel it
        </Button>
        <a href={keepHref} className={buttonClasses("quiet", "md")}>
          Keep my appointment
        </a>
      </div>
    </form>
  );
}

/** Confirms a move; if the time went meanwhile, offers the nearest open times. */
export function RescheduleForm({
  action,
  staffId,
  start,
  zone,
  slug,
  serviceId,
  confirmPath,
  pickerHref,
}: {
  action: Action;
  staffId: string;
  start: string;
  zone: string;
  slug: string;
  serviceId: string;
  confirmPath: string;
  pickerHref: string;
}) {
  const [state, formAction, pending] = useActionState(action, { status: "idle" });
  const taken = state.status === "taken" ? state : null;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!taken) return;
    rememberTaken({ slug, serviceId, staffId, start: taken.takenStart });
    heading.current?.focus();
  }, [taken, slug, serviceId, staffId]);

  if (taken) {
    return (
      <section
        aria-labelledby="moved-taken"
        className="flex flex-col gap-4 border-l-3 border-warning bg-warning-wash px-4 py-4"
      >
        <h2 id="moved-taken" ref={heading} tabIndex={-1} className="focus-ring font-medium">
          That time was just booked. Here are the nearest open times.
        </h2>
        <p className="num text-ink-muted">
          <span className="line-through decoration-1">
            {longDateOf(taken.takenStart, zone)}, {clockOf(taken.takenStart, zone)}
          </span>{" "}
          is taken.
        </p>
        <ul className="flex flex-col gap-2">
          {taken.alternatives.map((a) => (
            <li key={a.start}>
              <a
                href={`${confirmPath}?${new URLSearchParams({ staffId, start: a.start })}`}
                className="num flex min-h-12 items-center rounded-sm border border-border-input bg-paper-raised px-4 hover:border-ink"
              >
                {longDateOf(a.start, zone)}, {clockOf(a.start, zone)}
              </a>
            </li>
          ))}
        </ul>
        <a
          href={pickerHref}
          className="self-start text-sm text-accent underline underline-offset-4"
        >
          Choose another time
        </a>
      </section>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <Problem state={state} />
      <input type="hidden" name="staffId" value={staffId} />
      <input type="hidden" name="start" value={start} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" loading={pending}>
          Move my appointment
        </Button>
        <a href={pickerHref} className={buttonClasses("quiet", "md")}>
          Choose another time
        </a>
      </div>
    </form>
  );
}
