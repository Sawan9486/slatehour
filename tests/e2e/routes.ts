// Every address the app answers, by who may open it. tests/unit/routes.test.ts fails when a page
// or route is added and not listed, so nothing goes public without being thought about.

/** Anyone. */
export const PUBLIC_PAGES = [
  "/",
  "/terms",
  "/privacy",
  "/signin",
  "/styleguide",
  "/b/[slug]",
  "/b/[slug]/book/[serviceId]",
  "/b/[slug]/details",
  "/b/[slug]/find",
];
/** Only with that booking's secret (a token in the address or a cookie). */
export const TOKEN_PAGES = [
  "/b/[slug]/confirmed/[id]",
  "/b/[slug]/pay/[bookingId]",
  "/b/[slug]/m/[token]",
  "/b/[slug]/m/[token]/cancel",
  "/b/[slug]/m/[token]/emails",
  "/b/[slug]/m/[token]/reschedule",
  "/b/[slug]/m/[token]/reschedule/confirm",
];
/** Redirects to the first business of whoever is signed in. */
export const ENTRY_PAGES = ["/dashboard", "/dashboard/outbox"];
/** Always the 404. */
export const UNKNOWN_PAGES = ["/b/[slug]/[...rest]", "/dashboard/[slug]/[...rest]"];
/** The business's people; staff see their own part. */
export const STAFF_PAGES = [
  "/dashboard/[slug]",
  "/dashboard/[slug]/bookings",
  "/dashboard/[slug]/bookings/[id]",
  "/dashboard/[slug]/calendar",
  "/dashboard/[slug]/clients",
  "/dashboard/[slug]/clients/[id]",
  "/dashboard/[slug]/hours",
  "/dashboard/[slug]/outbox",
  "/dashboard/[slug]/services",
  "/dashboard/[slug]/staff",
];
/** The owner alone. */
export const OWNER_PAGES = [
  "/dashboard/[slug]/billing",
  "/dashboard/[slug]/services/[id]",
  "/dashboard/[slug]/services/new",
  "/dashboard/[slug]/settings",
  "/dashboard/[slug]/staff/[id]",
  "/dashboard/[slug]/staff/new",
  "/dashboard/[slug]/stats",
];
/** Not pages. How each is guarded is said beside it. */
export const HANDLERS: Record<string, string> = {
  "/api/auth/[...all]": "an allow-list of endpoints, rate limits, same-origin POST",
  "/api/cron/[job]": "Bearer secret",
  "/api/outbox/[emailId]/ics": "signed in, that business, staff their own",
  "/api/razorpay/webhook": "Razorpay's signature",
  "/api/t/[slug]/availability": "public: open times only",
  "/b/[slug]/m/[token]/appointment.ics": "that booking's token",
  "/b/[slug]/m/[token]/emails/[emailId]/ics": "that booking's token",
  "/b/[slug]/media/[file]": "public: a picture the business uses now",
};
