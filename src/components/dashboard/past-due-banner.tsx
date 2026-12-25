import { Banner } from "@/components/ui/banner";
import type { PastDue } from "@/lib/billing/past-due";
import { longDateOf } from "@/lib/public/slot-format";

/** Over every dashboard page while the plan is unpaid (PRD F16.10). Only the owner gets the link. */
export function PastDueBanner({
  due,
  zone,
  billingHref,
  owner,
}: {
  due: PastDue;
  zone: string;
  billingHref: string;
  owner: boolean;
}) {
  if (due.state === "ok") return null;
  const paused = due.state === "paused";
  return (
    <Banner
      kind={paused ? "paused" : "past-due"}
      action={
        owner ? (
          <a
            href={billingHref}
            className="inline-flex min-h-12 items-center font-medium text-ink underline underline-offset-4 focus-visible:focus-ring md:min-h-0"
          >
            Pay with another card
          </a>
        ) : null
      }
    >
      {paused
        ? "Online booking is paused because the plan hasn\u2019t been paid. Clients see the phone number instead."
        : `The last plan payment didn\u2019t go through. Online booking pauses on ${longDateOf(due.pausesAt, zone)} unless it\u2019s paid.`}
      {owner ? null : " The owner can fix this on the Billing page."}
    </Banner>
  );
}
