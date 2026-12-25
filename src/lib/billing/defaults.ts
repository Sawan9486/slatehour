// The test plans' defaults (PRD section 13 item 6): INR, because this Razorpay account refuses
// USD plans, at about the USD list prices ($29 and $79 at roughly ₹86 to the dollar). Read by
// env-schema.ts and by scripts/razorpay-setup.ts, so the plans and the app agree.
export const BILLING_DEFAULTS = {
  currency: "INR",
  studio: 250_000,
  practice: 680_000,
} as const;
