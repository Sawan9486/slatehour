// The API half of the Razorpay check: one USD order, one USD plan and one subscription on it, each
// reported as PASS or FAIL with Razorpay's error code and description. Only creates objects,
// each tagged with SLATEHOUR_NOTES; nothing is changed or removed afterwards (other
// apps may use the same account). Paying and refunding the order is the browser half:
// pnpm razorpay:pay.

import {
  call,
  createUsdOrder,
  describe,
  SLATEHOUR_NOTES,
  type Credentials,
  type Fetch,
  type Plan,
  type Subscription,
} from "./razorpay-api.ts";

export type Step = { name: string; outcome: "PASS" | "FAIL" | "SKIP"; detail: string };

export async function runChecks(creds: Credentials, fetchImpl?: Fetch): Promise<Step[]> {
  const steps: Step[] = [];

  const order = await createUsdOrder(creds, 500, "4.0 check: USD order", fetchImpl);
  steps.push(
    order.ok
      ? {
          name: "USD order ($5.00)",
          outcome: "PASS",
          detail: `${order.data.id}, ${order.data.currency} ${order.data.amount}, ${order.data.status}`,
        }
      : { name: "USD order ($5.00)", outcome: "FAIL", detail: describe(order.error) },
  );

  const plan = await call<Plan>(
    creds,
    "POST",
    "/plans",
    {
      period: "monthly",
      interval: 1,
      item: {
        name: "Slatehour 4.0 check",
        amount: 1900,
        currency: "USD",
        description: "Test-mode check plan; not used by the app.",
      },
      notes: { ...SLATEHOUR_NOTES, purpose: "4.0 check: USD plan" },
    },
    fetchImpl,
  );
  steps.push(
    plan.ok
      ? {
          name: "USD plan ($19.00 monthly)",
          outcome: "PASS",
          detail: `${plan.data.id}, ${plan.data.item.currency} ${plan.data.item.amount}`,
        }
      : { name: "USD plan ($19.00 monthly)", outcome: "FAIL", detail: describe(plan.error) },
  );

  if (!plan.ok) {
    steps.push({ name: "Subscription on the plan", outcome: "SKIP", detail: "no plan to use" });
  } else {
    const sub = await call<Subscription>(
      creds,
      "POST",
      "/subscriptions",
      {
        plan_id: plan.data.id,
        total_count: 12,
        quantity: 1,
        customer_notify: false,
        notes: { ...SLATEHOUR_NOTES, purpose: "4.0 check: subscription" },
      },
      fetchImpl,
    );
    steps.push(
      sub.ok
        ? {
            name: "Subscription on the plan",
            outcome: "PASS",
            detail: `${sub.data.id}, ${sub.data.status}`,
          }
        : { name: "Subscription on the plan", outcome: "FAIL", detail: describe(sub.error) },
    );
  }
  return steps;
}

export function report(steps: Step[]): string {
  const width = Math.max(...steps.map((s) => s.name.length));
  return steps
    .map((s) => `${s.outcome.padEnd(4)}  ${s.name.padEnd(width)}  ${s.detail}`)
    .join("\n");
}
