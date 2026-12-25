"use client";

// Business details, accent and booking policy in one form (PRD F17). The server checks it all
// again (lib/dashboard/settings.ts); the messages come back next to their fields.

import { useRouter } from "next/navigation";
import { useActionState } from "react";
import { useEarly } from "@/components/early/use-early";
import { saveSettingsAction, type SettingsState } from "@/app/dashboard/[slug]/settings/actions";
import { Button } from "@/components/ui/button";
import { FormProblem } from "@/components/ui/form-problem";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { AccentField } from "./accent-field";
import { submitKeeping } from "./submit-keeping";

export type SettingsValues = {
  phone: string;
  line1: string;
  line2: string;
  city: string;
  region: string;
  postal: string;
  intro: string;
  accentHex: string;
  cancellationWindowHours: string;
  minNoticeMinutes: string;
  horizonDays: string;
};

const legend = "font-display text-xl";

export function SettingsForm({
  slug,
  values,
  notices,
}: {
  slug: string;
  values: SettingsValues;
  notices: { value: string; label: string }[];
}) {
  const router = useRouter();
  const toast = useToast();
  const early = useEarly("form");
  const [state, action, pending] = useActionState<SettingsState | null, FormData>(
    async (_prev, form) => {
      const r = await saveSettingsAction(slug, form);
      if (r.ok) {
        toast("success", r.message);
        router.refresh();
      }
      return r;
    },
    null,
  );
  const errors = state && !state.ok ? (state.fieldErrors ?? {}) : {};

  return (
    <form
      {...early}
      onSubmit={submitKeeping(action)}
      className="flex max-w-form flex-col gap-10"
      noValidate
    >
      {state && !state.ok ? <FormProblem on={state}>{state.message}</FormProblem> : null}

      <section aria-labelledby="st-details" className="flex flex-col gap-5">
        <h2 id="st-details" className={legend}>
          Business details
        </h2>
        <Input
          id="st-phone"
          name="phone"
          type="tel"
          label="Phone (optional)"
          hint="Clients call this when they can't change a booking online."
          defaultValue={values.phone}
          error={errors.phone}
        />
        <Input
          id="st-line1"
          name="line1"
          label="Street address"
          defaultValue={values.line1}
          error={errors.line1}
          required
        />
        <Input
          id="st-line2"
          name="line2"
          label="Suite or floor (optional)"
          defaultValue={values.line2}
          error={errors.line2}
        />
        <div className="grid gap-4 sm:grid-cols-[1fr_96px_128px]">
          <Input
            id="st-city"
            name="city"
            label="City"
            defaultValue={values.city}
            error={errors.city}
            required
          />
          <Input
            id="st-region"
            name="region"
            label="State"
            maxLength={2}
            defaultValue={values.region}
            error={errors.region}
            required
          />
          <Input
            id="st-postal"
            name="postal"
            label="ZIP code"
            inputMode="numeric"
            defaultValue={values.postal}
            error={errors.postal}
            required
          />
        </div>
        <Textarea
          id="st-intro"
          name="intro"
          label="Intro (optional)"
          hint="A sentence or two at the top of your booking page."
          rows={4}
          maxLength={400}
          defaultValue={values.intro}
          error={errors.intro}
        />
      </section>

      <section aria-labelledby="st-color" className="flex flex-col gap-5">
        <h2 id="st-color" className={legend}>
          Color
        </h2>
        <AccentField id="st-accent" defaultValue={values.accentHex} error={errors.accentHex} />
      </section>

      <section aria-labelledby="st-policy" className="flex flex-col gap-5">
        <h2 id="st-policy" className={legend}>
          Booking policy
        </h2>
        <Input
          id="st-window"
          name="cancellationWindowHours"
          label="Clients can change or cancel online until"
          hint="Hours before the appointment. After that, they call you."
          inputMode="numeric"
          suffix="hours"
          className="pr-16"
          defaultValue={values.cancellationWindowHours}
          error={errors.cancellationWindowHours}
          required
        />
        <Select
          id="st-notice"
          name="minNoticeMinutes"
          label="How soon someone can book"
          options={notices}
          defaultValue={values.minNoticeMinutes}
          error={errors.minNoticeMinutes}
        />
        <Input
          id="st-horizon"
          name="horizonDays"
          label="How far ahead someone can book"
          inputMode="numeric"
          suffix="days"
          defaultValue={values.horizonDays}
          error={errors.horizonDays}
          required
        />
      </section>

      <div className="border-t border-rule pt-4">
        <Button type="submit" loading={pending}>
          Save settings
        </Button>
      </div>
    </form>
  );
}
