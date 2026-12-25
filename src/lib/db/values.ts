// Allowed values for text columns. The schema turns each list into a check constraint, so the
// database and the TypeScript types come from the same place. American spelling: "canceled".

export const PLANS = ["starter", "studio", "practice"] as const;
export const SUBSCRIPTION_STATUSES = ["active", "past_due", "canceled", "none"] as const;
/** Paid plans: the ones a Razorpay subscription can be for. */
export const PAID_PLANS = ["studio", "practice"] as const;
/** Razorpay's own subscription statuses (razorpay.com/docs/payments/subscriptions/states). */
export const RAZORPAY_SUBSCRIPTION_STATUSES = [
  "created",
  "authenticated",
  "active",
  "pending",
  "halted",
  "cancelled",
  "completed",
  "expired",
  "paused",
] as const;
export const MEMBERSHIP_ROLES = ["owner", "staff"] as const;

export const BOOKING_STATUSES = [
  "pending_payment",
  "confirmed",
  "completed",
  "no_show",
  "canceled",
  "expired",
] as const;
/** Statuses that hold the staff member's time. The exclusion constraint covers exactly these. */
export const ACTIVE_BOOKING_STATUSES = ["pending_payment", "confirmed"] as const;

export const DEPOSIT_STATUSES = [
  "none",
  "pending",
  "paid",
  "refund_due",
  "refunded",
  "forfeited",
] as const;
export const BOOKING_SOURCES = ["public", "dashboard"] as const;
export const ACTORS = ["client", "owner", "staff", "system"] as const;

export const EMAIL_KINDS = [
  "confirmed",
  "changed",
  "canceled",
  "reminder",
  "manage_links",
  "new_booking",
] as const;
export const EMAIL_DELIVERIES = ["outbox", "owner_copy", "copy_failed"] as const;
export const JOBS = ["reminders", "expire-holds", "reset-demo"] as const;

export type Plan = (typeof PLANS)[number];
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];
export type PaidPlan = (typeof PAID_PLANS)[number];
export type RazorpaySubscriptionStatus = (typeof RAZORPAY_SUBSCRIPTION_STATUSES)[number];
export type MembershipRole = (typeof MEMBERSHIP_ROLES)[number];
export type BookingStatus = (typeof BOOKING_STATUSES)[number];
export type DepositStatus = (typeof DEPOSIT_STATUSES)[number];
export type EmailKind = (typeof EMAIL_KINDS)[number];
export type EmailDelivery = (typeof EMAIL_DELIVERIES)[number];
export type BookingSource = (typeof BOOKING_SOURCES)[number];
export type Actor = (typeof ACTORS)[number];

/** `column in ('a', 'b')` for a check constraint. Values are our own constants, never input. */
export function inList(column: string, values: readonly string[]): string {
  return `${column} in (${values.map((v) => `'${v.replaceAll("'", "''")}'`).join(", ")})`;
}
