"use client";

// Change plan and cancel (PRD F16.4, F16.5). Both ask first, then ask Razorpay; the plan on the
// page changes only once its webhook has arrived (F16.9), so the page looks again for a while.
// When Razorpay refuses a change, the reason and a new subscription are offered on the page, not
// in the dialog: Checkout can't take the focus from an open dialog.

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  cancelPlanAction,
  changePlanAction,
  type ChangeState,
} from "@/app/dashboard/[slug]/billing/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogCancel } from "@/components/ui/dialog";
import { SubscribeButton } from "./subscribe-button";

const LOOK_AGAIN_MS = 3000;
const LOOKS = 6;

function useAsk(run: () => Promise<ChangeState>) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ChangeState | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => () => void (timer.current && clearInterval(timer.current)), []);

  async function confirm() {
    setBusy(true);
    const r = await run().catch((): ChangeState => ({
      ok: false,
      code: "ERROR",
      message: "Something went wrong. Reload the page to see where things stand.",
    }));
    setBusy(false);
    setResult(r);
    if (r.ok || r.code === "UPDATE_REFUSED") setOpen(false);
    if (r.ok) {
      router.refresh();
      let looks = 0;
      if (timer.current) clearInterval(timer.current);
      timer.current = setInterval(() => {
        looks += 1;
        router.refresh();
        if (looks >= LOOKS && timer.current) clearInterval(timer.current);
      }, LOOK_AGAIN_MS);
    }
  }
  return {
    open,
    busy,
    result,
    confirm,
    onOpenChange: (o: boolean) => {
      setOpen(o);
      if (o) setResult(null);
    },
  };
}

export type RefusedPreview = { message: string };

export function ChangePlan({
  slug,
  plan,
  planLabel,
  currentLabel,
  upgrade,
  bills,
  until,
  replaceLine,
  preview,
}: {
  slug: string;
  plan: "studio" | "practice";
  planLabel: string;
  currentLabel: string;
  upgrade: boolean;
  /** "₹6,800": what the test plan really bills. */
  bills: string;
  /** When a downgrade takes effect, or null if Razorpay hasn't said. */
  until: string | null;
  replaceLine: string;
  /** Styleguide only: the refused state. */
  preview?: RefusedPreview;
}) {
  const ask = useAsk(() => changePlanAction(slug, plan));
  const refused =
    preview ??
    (ask.result && !ask.result.ok && ask.result.code === "UPDATE_REFUSED" ? ask.result : null);

  if (ask.result?.ok) {
    return (
      <p role="status" className="text-sm font-medium">
        {ask.result.message}
      </p>
    );
  }
  if (refused) {
    return (
      <div className="flex flex-col gap-3">
        <p role="alert" className="border-l-3 border-warning bg-warning-wash px-3 py-2 text-sm">
          {refused.message} You can start {planLabel} as a new subscription instead.
        </p>
        <SubscribeButton
          slug={slug}
          plan={plan}
          label={`Start ${planLabel}`}
          describedBy={`replace-${plan}`}
        />
        <p id={`replace-${plan}`} className="num text-sm text-ink-muted">
          Test checkout bills {bills} a month. {replaceLine}
        </p>
      </div>
    );
  }
  const verb = upgrade ? "Upgrade" : "Change";
  return (
    <div className="flex flex-col gap-2">
      <Dialog
        open={ask.open}
        onOpenChange={ask.onOpenChange}
        trigger={
          <Button variant={upgrade ? "primary" : "secondary"} className="w-full">
            {verb} to {planLabel}
          </Button>
        }
        title={`${verb} to ${planLabel}?`}
        description={
          upgrade
            ? `${planLabel} starts now. Razorpay charges the difference for the rest of this month to the test card, then ${bills} a month.`
            : `You keep ${currentLabel} until ${until ?? "the end of the paid month"}. ${planLabel} then bills ${bills} a month on the test card.`
        }
        error={ask.result && !ask.result.ok ? ask.result.message : null}
        footer={
          <>
            <DialogCancel>Keep {currentLabel}</DialogCancel>
            <Button loading={ask.busy} onClick={ask.confirm}>
              {verb} to {planLabel}
            </Button>
          </>
        }
      />
      <p className="num text-sm text-ink-muted">Test checkout bills {bills} a month.</p>
    </div>
  );
}

export function CancelPlan({
  slug,
  planLabel,
  until,
}: {
  slug: string;
  planLabel: string;
  until: string | null;
}) {
  const ask = useAsk(() => cancelPlanAction(slug));
  if (ask.result?.ok) {
    return (
      <p role="status" className="text-sm font-medium">
        {ask.result.message}
      </p>
    );
  }
  return (
    <Dialog
      open={ask.open}
      onOpenChange={ask.onOpenChange}
      trigger={
        <Button variant="quiet" size="sm" className="self-start">
          Cancel plan
        </Button>
      }
      title={`Cancel ${planLabel}?`}
      description={`${planLabel} runs until ${until ?? "the end of the paid month"}, then you move to Starter: one staff member and no deposits. Staff, bookings and saved deposits stay.`}
      error={ask.result && !ask.result.ok ? ask.result.message : null}
      footer={
        <>
          <DialogCancel>Keep {planLabel}</DialogCancel>
          <Button variant="danger" loading={ask.busy} onClick={ask.confirm}>
            Cancel plan
          </Button>
        </>
      }
    />
  );
}
