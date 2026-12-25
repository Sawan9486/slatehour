import { buttonClasses } from "@/components/ui/button";

/** In place of the new-staff form when every active place on the plan is taken (PRD F22). */
export function PlanFull({
  planLabel,
  limit,
  next,
  billingHref,
  backHref,
}: {
  planLabel: string;
  limit: number;
  /** The plan with room, or null on the largest. */
  next: { label: string; staff: number } | null;
  billingHref: string;
  backHref: string;
}) {
  return (
    <section
      aria-labelledby="plan-full"
      className="flex max-w-form flex-col gap-3 border-l-3 border-warning bg-warning-wash px-4 py-4"
    >
      <h2 id="plan-full" className="font-medium">
        {limit === 1
          ? `${planLabel} has room for one active staff member, and that place is taken.`
          : `${planLabel} has room for ${limit} active\u00a0staff, and all ${limit} are in use.`}
      </h2>
      <p className="text-sm">
        {next
          ? `${next.label} takes up to ${next.staff}. Change plan on the Billing page, or turn someone off on their page to free a place.`
          : "Turn someone off on their page to free a place."}
      </p>
      <div className="flex flex-wrap gap-3">
        {next ? (
          <a href={billingHref} className={buttonClasses("primary", "sm")}>
            See plans
          </a>
        ) : null}
        <a href={backHref} className={buttonClasses("secondary", "sm")}>
          Back to staff
        </a>
      </div>
    </section>
  );
}
