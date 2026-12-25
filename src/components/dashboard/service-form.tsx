"use client";

// Add or edit a service (PRD F3.1). The server checks everything again (lib/dashboard/forms.ts);
// the messages come back next to their fields. On Starter the deposit can't be set (F22).

import { useRouter } from "next/navigation";
import { useActionState } from "react";
import { useEarly } from "@/components/early/use-early";
import { saveServiceAction, type SaveState } from "@/app/dashboard/[slug]/settings-actions";
import { Button } from "@/components/ui/button";
import { FormProblem } from "@/components/ui/form-problem";
import { Checkbox } from "@/components/ui/choice";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import type { ServiceValues } from "./service-values";
import { submitKeeping } from "./submit-keeping";

export function ServiceForm({
  slug,
  id,
  values,
  categories,
  depositsAllowed,
  planLabel,
}: {
  slug: string;
  /** Null for a new service. */
  id: string | null;
  values: ServiceValues;
  categories: string[];
  depositsAllowed: boolean;
  planLabel: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const early = useEarly("form");
  const [state, action, pending] = useActionState<SaveState | null, FormData>(
    async (_prev, form) => {
      const r = await saveServiceAction(slug, id, form);
      if (r.ok) {
        toast("success", r.message);
        if (!id && r.id) router.replace(`/dashboard/${slug}/services/${r.id}`);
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
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          id="sv-name"
          name="name"
          label="Name"
          defaultValue={values.name}
          error={errors.name}
          required
        />
        <Input
          id="sv-category"
          name="category"
          label="Group"
          hint="Services are grouped by this on the booking page."
          list="sv-categories"
          defaultValue={values.category}
          error={errors.category}
          required
        />
        <datalist id="sv-categories">
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </div>
      <Textarea
        id="sv-description"
        name="description"
        label="Description (optional)"
        hint="Up to 280 characters."
        rows={3}
        defaultValue={values.description}
        error={errors.description}
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <Input
          id="sv-duration"
          name="durationMin"
          label="Length"
          inputMode="numeric"
          suffix="min"
          defaultValue={values.durationMin}
          error={errors.durationMin}
          required
        />
        <Input
          id="sv-price"
          name="price"
          label="Price"
          inputMode="decimal"
          prefix="$"
          defaultValue={values.price}
          error={errors.price}
          required
        />
        <Input
          id="sv-deposit"
          name="deposit"
          label="Deposit (optional)"
          inputMode="decimal"
          prefix="$"
          defaultValue={depositsAllowed ? values.deposit : ""}
          disabled={!depositsAllowed}
          hint={
            depositsAllowed
              ? "Paid by card when booking."
              : `Deposits come with Studio and Practice; this business is on ${planLabel}.`
          }
          error={errors.deposit}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Input
          id="sv-before"
          name="bufferBeforeMin"
          label="Buffer before"
          inputMode="numeric"
          suffix="min"
          defaultValue={values.bufferBeforeMin}
          error={errors.bufferBeforeMin}
        />
        <Input
          id="sv-after"
          name="bufferAfterMin"
          label="Buffer after"
          inputMode="numeric"
          suffix="min"
          defaultValue={values.bufferAfterMin}
          error={errors.bufferAfterMin}
        />
        <Input
          id="sv-sort"
          name="sortOrder"
          label="Order"
          hint="Lower comes first."
          inputMode="numeric"
          defaultValue={values.sortOrder}
          error={errors.sortOrder}
        />
      </div>
      <Checkbox
        id="sv-active"
        name="active"
        label="Bookable"
        hint="Off hides it from the booking page. Its past bookings stay."
        defaultChecked={values.active}
      />
      <div className="flex flex-wrap gap-3 border-t border-rule pt-4">
        <Button type="submit" loading={pending}>
          {id ? "Save service" : "Add service"}
        </Button>
      </div>
    </form>
  );
}
