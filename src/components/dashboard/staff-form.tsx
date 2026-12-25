"use client";

// Add or edit a staff member (PRD F3.3) and the services they offer. Turning someone on counts
// against the plan (F22); the server refuses past the limit and says what to do.

import { useRouter } from "next/navigation";
import { useActionState } from "react";
import { useEarly } from "@/components/early/use-early";
import { saveStaffAction, type SaveState } from "@/app/dashboard/[slug]/settings-actions";
import { Button } from "@/components/ui/button";
import { FormProblem } from "@/components/ui/form-problem";
import { Checkbox, Fieldset } from "@/components/ui/choice";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { submitKeeping } from "./submit-keeping";

export type StaffValues = {
  displayName: string;
  credentials: string;
  bio: string;
  sortOrder: string;
  active: boolean;
  serviceIds: string[];
};

export function StaffForm({
  slug,
  id,
  values,
  services,
}: {
  slug: string;
  id: string | null;
  values: StaffValues;
  services: { id: string; name: string; detail: string }[];
}) {
  const router = useRouter();
  const toast = useToast();
  const early = useEarly("form");
  const [state, action, pending] = useActionState<SaveState | null, FormData>(
    async (_prev, form) => {
      const r = await saveStaffAction(slug, id, form);
      if (r.ok) {
        toast("success", r.message);
        if (!id && r.id) router.replace(`/dashboard/${slug}/staff/${r.id}`);
        else router.refresh();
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
      className="flex max-w-form flex-col gap-5"
      noValidate
    >
      {state && !state.ok ? <FormProblem on={state}>{state.message}</FormProblem> : null}
      <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
        <Input
          id="st-name"
          name="displayName"
          label="Name"
          hint="As clients see it on the booking page."
          defaultValue={values.displayName}
          error={errors.displayName}
          required
        />
        <Input
          id="st-credentials"
          name="credentials"
          label="Credentials (optional)"
          hint="Such as DPT."
          defaultValue={values.credentials}
          error={errors.credentials}
        />
      </div>
      <Textarea
        id="st-bio"
        name="bio"
        label="Short bio (optional)"
        hint="Up to 200 characters."
        rows={3}
        defaultValue={values.bio}
        error={errors.bio}
      />
      <Fieldset legend="Services they offer">
        {services.length === 0 ? (
          <p className="text-sm text-ink-muted">No services yet.</p>
        ) : (
          <div className="grid sm:grid-cols-2 sm:gap-x-6">
            {services.map((s) => (
              <Checkbox
                key={s.id}
                id={`st-svc-${s.id}`}
                name="serviceIds"
                value={s.id}
                label={s.name}
                hint={s.detail}
                defaultChecked={values.serviceIds.includes(s.id)}
              />
            ))}
          </div>
        )}
        {errors.services ? <p className="text-sm text-error">{errors.services}</p> : null}
      </Fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          id="st-sort"
          name="sortOrder"
          label="Order"
          hint="Lower comes first."
          inputMode="numeric"
          defaultValue={values.sortOrder}
          error={errors.sortOrder}
        />
      </div>
      <Checkbox
        id="st-active"
        name="active"
        label="Active"
        hint="Off hides them from the booking page and frees their place on the plan. Their bookings stay."
        defaultChecked={values.active}
      />
      <div className="flex flex-wrap gap-3 border-t border-rule pt-4">
        <Button type="submit" loading={pending}>
          {id ? "Save" : "Add staff member"}
        </Button>
      </div>
    </form>
  );
}
