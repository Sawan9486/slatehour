// Words on the public pages that the tenant row doesn't hold yet (policy, deposit and access lines,
// in each business's own voice), from docs/DEMO_DATA.md sections 2 and 3. Keyed by slug; any
// other tenant gets plain lines built from its settings. The policy line
// follows the cancellation window in Settings.

import type { WeeklyRangeRow } from "@/lib/public/hours";

/** "24 hours", "1 hour". */
const hoursOf = (n: number) => `${n} ${n === 1 ? "hour" : "hours"}`;

export type HomeLayout = "price-board" | "visit-types";

const week = (days: number[], start: string, end: string): WeeklyRangeRow[] =>
  days.map((weekday) => ({ weekday, start, end }));

export type TenantCopy = {
  /** DESIGN.md section 7: Juniper Row is a cover and a price board, Stonecrop a split layout
   *  with numbered visit types. */
  layout: HomeLayout;
  policyLine: string;
  depositLine: string | null;
  accessHeading: string;
  accessLine: string | null;
  /** Shown under the visit types (Stonecrop). */
  notSureLine: string | null;
  /** Hint under the note field on the details form. */
  noteHint: string;
  /** One line above the footer, e.g. Stonecrop's health-information disclaimer. */
  footerNote: string | null;
  /** Shown once a booking is confirmed (Stonecrop: arrive early for a first visit). */
  arrivalLine: string | null;
  /** The hours the business advertises (DEMO_DATA.md). Null: derived from staff hours. They
   *  aren't always the same: Stonecrop opens at 7 on Wednesdays although Ruth, the 7 o'clock
   *  therapist, isn't in that day. */
  openingHours: WeeklyRangeRow[] | null;
};

/** The policy in each business's voice, for the cancellation window set in Settings. */
const POLICY: Record<string, (window: number) => string> = {
  "juniper-row": (w) =>
    w === 0
      ? "Need to move your appointment? Do it here any time before it starts."
      : `Need to move your appointment? Do it here up to ${hoursOf(w)} before. After that, give us a call.`,
  stonecrop: (w) =>
    w === 0
      ? "You can change or cancel online any time before your appointment."
      : `Please give us ${hoursOf(w)}${w === 1 ? "'s" : "'"} notice to change or cancel. Inside ${hoursOf(w)}, call the front desk.`,
};
const plainPolicy = (w: number) =>
  w === 0
    ? "You can change or cancel online any time before your appointment."
    : `You can change or cancel online up to ${hoursOf(w)} before. After that, please call us.`;

const COPY: Record<string, Omit<TenantCopy, "policyLine">> = {
  "juniper-row": {
    layout: "price-board",
    depositLine: "Color services take a deposit when you book. It comes off your bill.",
    accessHeading: "Parking",
    accessLine:
      "Two spots behind the salon, off the alley. Street parking on Pennant is free after 6.",
    notSureLine: null,
    noteHint: "Please don't include medical details.",
    footerNote: null,
    arrivalLine: null,
    openingHours: [...week([2, 3, 4, 5], "10:00", "19:00"), ...week([6], "09:00", "17:00")],
  },
  stonecrop: {
    layout: "visit-types",
    depositLine: null,
    accessHeading: "Getting here",
    accessLine: "Step-free entrance on Larkspur. Bike racks out front. Street parking.",
    notSureLine: "Not sure which to book? Book an initial evaluation.",
    noteHint: "Please don't include medical details here. We'll ask in person.",
    footerNote: "Demo clinic. No health information is collected or stored.",
    arrivalLine: "First visit? Please arrive 10 minutes early.",
    openingHours: [
      ...week([1, 2, 3, 4], "07:00", "19:00"),
      ...week([5], "07:00", "15:00"),
      ...week([6], "08:00", "12:00"),
    ],
  },
};

const PLAIN: Omit<TenantCopy, "policyLine"> = {
  layout: "price-board",
  depositLine: null,
  accessHeading: "Getting here",
  accessLine: null,
  notSureLine: null,
  noteHint: "Please don't include medical details.",
  footerNote: null,
  arrivalLine: null,
  openingHours: null,
};

export function tenantCopy(slug: string, cancellationWindowHours: number): TenantCopy {
  const policyLine = (POLICY[slug] ?? plainPolicy)(cancellationWindowHours);
  return { ...(COPY[slug] ?? PLAIN), policyLine };
}
