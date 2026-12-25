// What each plan allows (PRD F16.1, F22). Billing itself is in lib/billing.

import type { Plan } from "@/lib/db/values";

export const PLAN_LIMITS: Record<
  Plan,
  { label: string; staff: number; deposits: boolean; reminders: boolean }
> = {
  starter: { label: "Starter", staff: 1, deposits: false, reminders: false },
  studio: { label: "Studio", staff: 5, deposits: true, reminders: true },
  practice: { label: "Practice", staff: 15, deposits: true, reminders: true },
};

export function limitsFor(plan: string) {
  return PLAN_LIMITS[(plan in PLAN_LIMITS ? plan : "starter") as Plan];
}

/**
 * Whether one more active staff member fits the plan. Inactive staff don't count: turning
 * someone off frees their place, and their past bookings stay.
 */
export function canAddActiveStaff(plan: string, activeCount: number): boolean {
  return activeCount < limitsFor(plan).staff;
}

/** The plan that fits `n` active staff, for the upgrade line; null when none does. */
export function planForStaff(n: number): Plan | null {
  const fit = (Object.keys(PLAN_LIMITS) as Plan[]).find((p) => PLAN_LIMITS[p].staff >= n);
  return fit ?? null;
}
