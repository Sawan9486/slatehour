// What the billing page says about plans and the test checkout (PRD F16.1, section 13 item 6).

import type { Plan } from "@/lib/db/values";

export const PLAN_FEATURES: Record<Plan, string[]> = {
  starter: ["1 staff member", "Online booking", "Email confirmations"],
  studio: ["Up to 5 staff", "Deposits by card", "Reminder emails"],
  practice: ["Up to 15 staff", "Everything in Studio"],
};

/** The Razorpay test card for subscriptions (their docs; an Indian Visa). */
export const SUBSCRIPTION_TEST_CARD = "4718 6091 0820 4366";

/** "Test checkout bills ₹2,500 a month." Beside each button, always the real currency. */
export function testBillLine(amount: string): string {
  return `Test checkout bills ${amount} a month.`;
}

/**
 * Why the test bill isn't the list price, from the configured currency: an account with USD
 * plans needs no change here. Never suggests real money is taken.
 */
export function testCheckoutNote(currency: string): string {
  if (currency === "USD") {
    return "This demo\u2019s checkout is Razorpay in test mode. No real money is taken.";
  }
  const name =
    currency === "INR"
      ? "Indian rupees"
      : (new Intl.DisplayNames("en-US", { type: "currency" }).of(currency) ?? currency);
  return `Prices are in US dollars, the list price. This demo\u2019s checkout is Razorpay in test mode, and that Razorpay account can\u2019t make plans in dollars, so the test bill is in ${name}: the amounts under the buttons. No real money is taken.`;
}

/** "June 14, 2026" in the business's zone: when money or a plan changes, the year is said. */
export function fullDate(at: Date, zone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: zone, dateStyle: "long" }).format(at);
}

/** Before a new subscription takes over from a live one (F16.4). */
export function replaceLine(current: string): string {
  return `It starts today. Your current ${current} subscription is canceled when it does, and the rest of its month isn\u2019t refunded.`;
}

export const INVOICE_STATUS: Record<
  string,
  { label: string; tone: "success" | "warning" | "neutral" }
> = {
  paid: { label: "Paid", tone: "success" },
  issued: { label: "Not paid", tone: "warning" },
  partially_paid: { label: "Partly paid", tone: "warning" },
  expired: { label: "Expired", tone: "neutral" },
  cancelled: { label: "Canceled", tone: "neutral" },
  draft: { label: "Draft", tone: "neutral" },
  deleted: { label: "Deleted", tone: "neutral" },
};

/** Razorpay's page for an invoice, only when the link really is Razorpay's. */
export function invoiceHref(url: string | null): string | null {
  if (!url || !URL.canParse(url)) return null;
  const { protocol, hostname } = new URL(url);
  const theirs = ["rzp.io", "razorpay.com"].some(
    (h) => hostname === h || hostname.endsWith(`.${h}`),
  );
  return protocol === "https:" && theirs ? url : null;
}
