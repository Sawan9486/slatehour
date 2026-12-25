// The two test plans for subscription billing (PRD F16.1, section 13 item 6).
//
// Other apps may use the same Razorpay account. This only ever reads plans
// and creates new ones carrying notes.app = "slatehour" and notes.plan; it never edits or
// deletes a plan (Razorpay has no plan update anyway), and it looks only at plans with the
// marker. Running it twice finds the plans made the first time and creates nothing.
// Shapes from razorpay.com/docs/api/payments/subscriptions (read 23 Dec 2026): POST /v1/plans,
// GET /v1/plans?count=100&skip=n (items carry notes, an empty one as []).

import {
  call,
  SLATEHOUR_NOTES,
  type Credentials,
  type Fetch,
  type Result,
} from "./razorpay-api.ts";

export type PlanKey = "studio" | "practice";
export type PlanSpec = { key: PlanKey; name: string; amount: number; currency: string };

type RazorpayPlan = {
  id: string;
  period: string;
  interval: number;
  item: { name?: string; amount: number; currency: string };
  notes: Record<string, string> | unknown[] | null;
  created_at?: number;
};

export type PlanOutcome = { key: PlanKey; id: string; created: boolean };

const NAMES: Record<PlanKey, string> = {
  studio: "Slatehour Studio",
  practice: "Slatehour Practice",
};

export function planSpecs(
  env: Record<string, string | undefined>,
  defaults: {
    currency: string;
    studio: number;
    practice: number;
  },
): PlanSpec[] {
  const currency = (env.BILLING_CURRENCY?.trim() || defaults.currency).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency))
    throw new Error("BILLING_CURRENCY must be a three-letter code.");
  const amount = (raw: string | undefined, fallback: number, name: string) => {
    const n = raw?.trim() ? Number(raw) : fallback;
    if (!Number.isInteger(n) || n < 100)
      throw new Error(`${name} must be a whole amount of at least 100.`);
    return n;
  };
  return [
    {
      key: "studio",
      name: NAMES.studio,
      currency,
      amount: amount(env.BILLING_AMOUNT_STUDIO, defaults.studio, "BILLING_AMOUNT_STUDIO"),
    },
    {
      key: "practice",
      name: NAMES.practice,
      currency,
      amount: amount(env.BILLING_AMOUNT_PRACTICE, defaults.practice, "BILLING_AMOUNT_PRACTICE"),
    },
  ];
}

/** Ours, for this plan, monthly, at this amount and currency. */
export function matches(plan: RazorpayPlan, spec: PlanSpec): boolean {
  const notes = Array.isArray(plan.notes) || !plan.notes ? {} : plan.notes;
  return (
    notes.app === SLATEHOUR_NOTES.app &&
    notes.plan === spec.key &&
    plan.period === "monthly" &&
    plan.interval === 1 &&
    plan.item?.amount === spec.amount &&
    plan.item?.currency === spec.currency
  );
}

async function allPlans(creds: Credentials, fetchImpl?: Fetch): Promise<Result<RazorpayPlan[]>> {
  const out: RazorpayPlan[] = [];
  for (let skip = 0; skip < 5000; skip += 100) {
    const r = await call<{ items?: RazorpayPlan[] }>(
      creds,
      "GET",
      `/plans?count=100&skip=${skip}`,
      undefined,
      fetchImpl,
    );
    if (!r.ok) return r;
    const items = r.data.items ?? [];
    out.push(...items);
    if (items.length < 100) break;
  }
  return { ok: true, data: out };
}

/** Finds or creates each plan. Only ever creates; returns the IDs to store. */
export async function ensurePlans(
  creds: Credentials,
  specs: PlanSpec[],
  fetchImpl?: Fetch,
): Promise<Result<PlanOutcome[]>> {
  const existing = await allPlans(creds, fetchImpl);
  if (!existing.ok) return existing;
  const outcomes: PlanOutcome[] = [];
  for (const spec of specs) {
    // The oldest match, so a rerun keeps pointing at the same plan.
    const found = existing.data
      .filter((p) => matches(p, spec))
      .sort((a, b) => (a.created_at ?? 0) - (b.created_at ?? 0))[0];
    if (found) {
      outcomes.push({ key: spec.key, id: found.id, created: false });
      continue;
    }
    const made = await call<RazorpayPlan>(
      creds,
      "POST",
      "/plans",
      {
        period: "monthly",
        interval: 1,
        item: {
          name: spec.name,
          amount: spec.amount,
          currency: spec.currency,
          description: `Slatehour ${spec.key} plan, test mode (demo).`,
        },
        notes: { ...SLATEHOUR_NOTES, plan: spec.key },
      },
      fetchImpl,
    );
    if (!made.ok) return made;
    if (!made.data?.id?.startsWith("plan_")) {
      return {
        ok: false,
        error: {
          status: 200,
          code: "MALFORMED_RESPONSE",
          description: "The plan reply had no ID.",
        },
      };
    }
    outcomes.push({ key: spec.key, id: made.data.id, created: true });
  }
  return { ok: true, data: outcomes };
}
