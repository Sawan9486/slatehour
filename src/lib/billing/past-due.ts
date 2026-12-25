// What a failed subscription charge means for the business (PRD F16.10). The dashboard says so
// at once; the public booking pages keep working for 7 days, then pause. Pure.

export const GRACE_DAYS = 7;

export type BillingStanding = { subscriptionStatus: string; pastDueSince: Date | null };

export type PastDue =
  { state: "ok" } | { state: "grace"; pausesAt: Date } | { state: "paused"; pausedAt: Date };

export function pastDue(t: BillingStanding, now: Date): PastDue {
  if (t.subscriptionStatus !== "past_due" || !t.pastDueSince) return { state: "ok" };
  const at = new Date(t.pastDueSince.getTime() + GRACE_DAYS * 86_400_000);
  return now < at ? { state: "grace", pausesAt: at } : { state: "paused", pausedAt: at };
}
