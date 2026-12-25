import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { connection } from "next/server";
import { env } from "@/env";
import { InvoiceList } from "@/components/dashboard/invoice-list";
import { PageHeader } from "@/components/dashboard/page-header";
import { CancelPlan, ChangePlan } from "@/components/dashboard/plan-actions";
import { PlanStatus, type PlanStatusProps } from "@/components/dashboard/plan-status";
import { RateCard, type RateColumn } from "@/components/dashboard/rate-card";
import { SubscribeButton } from "@/components/dashboard/subscribe-button";
import {
  billingConfig,
  formatMinor,
  LIST_PRICE_USD_CENTS,
  PLAN_RANK,
  type BillingConfig,
} from "@/lib/billing/config";
import {
  fullDate,
  INVOICE_STATUS,
  invoiceHref,
  PLAN_FEATURES,
  replaceLine,
  SUBSCRIPTION_TEST_CARD,
  testBillLine,
  testCheckoutNote,
} from "@/lib/billing/copy";
import { billingOverview, listInvoices, type BillingOverview } from "@/lib/billing/manage";
import { pastDue } from "@/lib/billing/past-due";
import { dashboardAccess } from "@/lib/dashboard/access";
import { limitsFor } from "@/lib/dashboard/plans";
import { withTenant } from "@/lib/db";
import { PLANS, type PaidPlan, type Plan } from "@/lib/db/values";
import { formatCents } from "@/lib/money";
import { appBillingDeps } from "@/lib/payments/app-deps";
import { shortDateOf } from "@/lib/public/slot-format";

export const metadata: Metadata = { title: "Billing" };

type Props = { params: Promise<{ slug: string }> };

const label = (plan: Plan) => limitsFor(plan).label;

// Billing (PRD F16). Razorpay has no customer portal, so this is it: the plan and its status, the
// next charge, change plan, cancel, invoices. Prices are USD list prices; what the test plan
// really bills (INR on this account) is said beside every button and never shown as dollars.
// Owner only. Nothing here changes the plan: Razorpay's webhook does.
export default async function BillingPage({ params }: Props) {
  await connection();
  const { slug } = await params;
  const access = await dashboardAccess(slug, `/dashboard/${slug}/billing`, "owner");
  const o = await withTenant(access.tenantId, (tx) => billingOverview(tx, access.tenantId));
  const config = billingConfig(env);
  const ready = appBillingDeps() !== null;

  return (
    <main id="main" className="flex min-w-0 flex-col">
      <PageHeader title="Billing">
        <p className="text-sm text-ink-muted">You&rsquo;re on {label(o.plan)}.</p>
      </PageHeader>
      <div className="flex flex-col gap-10 px-4 py-6 md:px-8">
        {o.current ? (
          <section aria-labelledby="plan-h" className="flex flex-col gap-4">
            <h2 id="plan-h" className="font-display text-xl">
              Your plan
            </h2>
            <PlanStatus {...statusOf(slug, o, config, ready)} />
          </section>
        ) : null}
        <section aria-labelledby="plans-h" className="flex flex-col gap-4">
          <h2 id="plans-h" className="font-display text-xl">
            Plans
          </h2>
          <RateCard columns={PLANS.map((plan) => column(slug, plan, o, config, ready))} />
          <div className="flex max-w-prose flex-col gap-2 text-sm">
            {ready ? (
              <>
                <p>{testCheckoutNote(config.currency)}</p>
                <p className="num">
                  Test card: {SUBSCRIPTION_TEST_CARD}, any future date, any CVV. Agree to secure the
                  card, skip the first code, choose &ldquo;Pay on bank&rsquo;s page&rdquo; and then
                  Success.
                </p>
              </>
            ) : (
              <p>Subscribing isn&rsquo;t set up on this server yet.</p>
            )}
          </div>
        </section>
        <section aria-labelledby="invoices-h" className="flex flex-col gap-4">
          <h2 id="invoices-h" className="font-display text-xl">
            Invoices
          </h2>
          <Suspense
            fallback={<p className="text-sm text-ink-muted">Reading invoices from Razorpay…</p>}
          >
            <Invoices tenantId={access.tenantId} zone={o.timezone} />
          </Suspense>
        </section>
      </div>
    </main>
  );
}

/** The status, dates and actions of the live subscription. */
function statusOf(
  slug: string,
  o: BillingOverview,
  config: BillingConfig,
  ready: boolean,
): PlanStatusProps {
  const s = o.current!;
  const end = s.currentEnd ? fullDate(s.currentEnd, o.timezone) : null;
  const next = (s.scheduledPlan ?? s.plan) as PaidPlan;
  const bills = formatMinor(config.amounts[next], config.currency);
  const facts: PlanStatusProps["facts"] = [{ label: "Plan", value: label(s.plan) }];
  if (s.cancelAtPeriodEnd) {
    facts.push(
      { label: "Runs until", value: end ?? "The end of the paid month" },
      { label: "Then", value: "Starter, with nothing more to pay" },
    );
  } else {
    if (s.scheduledPlan) {
      facts.push({
        label: "Changes to",
        value: `${label(s.scheduledPlan)}${end ? ` on ${end}` : ""}`,
      });
    }
    const at = s.chargeAt ?? s.currentEnd;
    if (o.status !== "past_due" && at) {
      facts.push({
        label: "Next charge",
        value: `${bills} on ${fullDate(at, o.timezone)}, test mode`,
      });
    }
  }

  const due = pastDue({ subscriptionStatus: o.status, pastDueSince: o.pastDueSince }, new Date());
  const problem: ReactNode =
    due.state === "ok" ? undefined : (
      <div className="flex flex-col gap-3 border-l-3 border-warning bg-warning-wash px-4 py-3">
        <p className="text-sm">
          {o.pastDueSince
            ? `The charge on ${fullDate(o.pastDueSince, o.timezone)} didn’t go through. `
            : ""}
          Razorpay only changes the card on a subscription through its own email, which this demo
          can’t receive, so paying with another card starts a new subscription.
        </p>
        {ready ? (
          <div className="flex max-w-[320px] flex-col gap-2">
            <SubscribeButton
              slug={slug}
              plan={s.plan}
              label="Pay with another card"
              describedBy="another-card"
            />
            <p id="another-card" className="num text-sm">
              {testBillLine(formatMinor(config.amounts[s.plan], config.currency))} The unpaid
              subscription is canceled when the new one starts.
            </p>
          </div>
        ) : null}
      </div>
    );

  return {
    badge: s.cancelAtPeriodEnd
      ? { tone: "neutral", label: "Canceled" }
      : due.state === "ok"
        ? { tone: "success", label: "Active" }
        : { tone: "warning", label: "Past due" },
    facts,
    problem,
    action:
      ready && !s.cancelAtPeriodEnd ? (
        <CancelPlan slug={slug} planLabel={label(s.plan)} until={due.state === "ok" ? end : null} />
      ) : undefined,
  };
}

/** One plan of the rate card, with what can be done about it now. */
function column(
  slug: string,
  plan: Plan,
  o: BillingOverview,
  config: BillingConfig,
  ready: boolean,
): RateColumn {
  const base = {
    plan,
    name: label(plan),
    price: plan === "starter" ? "Free" : formatCents(LIST_PRICE_USD_CENTS[plan]),
    features: PLAN_FEATURES[plan],
    current: o.plan === plan,
  };
  if (plan === "starter" || !ready) return base;
  const s = o.current;
  const bills = formatMinor(config.amounts[plan], config.currency);
  const note = (text: string) => (
    <p id={`bills-${plan}`} className="num text-sm text-ink-muted">
      {text}
    </p>
  );
  const subscribe = (text: string) => (
    <>
      <SubscribeButton
        slug={slug}
        plan={plan}
        label={`Subscribe to ${label(plan)}`}
        variant={o.plan === plan ? "secondary" : "primary"}
        describedBy={`bills-${plan}`}
      />
      {note(text)}
    </>
  );

  // No live subscription (a seeded plan, or an ended one): everyone starts here (F16.2).
  if (!s) return { ...base, action: subscribe(testBillLine(bills)) };
  // Ending, or unpaid: Razorpay can't change it, so another plan is a new subscription. The
  // unpaid plan itself is paid for above.
  if (s.cancelAtPeriodEnd || (o.status === "past_due" && s.plan !== plan)) {
    return {
      ...base,
      action: subscribe(
        o.status === "past_due"
          ? `${testBillLine(bills)} The unpaid subscription is canceled when it starts.`
          : `${testBillLine(bills)} ${replaceLine(label(s.plan))}`,
      ),
    };
  }
  if (s.plan === plan || s.scheduledPlan) return base;
  return {
    ...base,
    action: (
      <ChangePlan
        slug={slug}
        plan={plan}
        planLabel={label(plan)}
        currentLabel={label(s.plan)}
        upgrade={PLAN_RANK[plan] > PLAN_RANK[s.plan]}
        bills={bills}
        until={s.currentEnd ? fullDate(s.currentEnd, o.timezone) : null}
        replaceLine={replaceLine(label(s.plan))}
      />
    ),
  };
}

async function Invoices({ tenantId, zone }: { tenantId: string; zone: string }) {
  const deps = appBillingDeps();
  const list = deps ? await listInvoices(deps, tenantId) : [];
  if (list === null) {
    return (
      <p role="status" className="text-sm">
        Razorpay didn&rsquo;t send the invoices just now. Reload the page to try again.
      </p>
    );
  }
  return (
    <InvoiceList
      rows={list.map((i) => {
        const at = i.issuedAt ?? i.paidAt ?? i.billingStart;
        return {
          id: i.id,
          date: at ? fullDate(at, zone) : "No date",
          period:
            i.billingStart && i.billingEnd
              ? `${shortDateOf(i.billingStart, zone)} to ${shortDateOf(i.billingEnd, zone)}`
              : null,
          amount: formatMinor(i.amount, i.currency),
          status: INVOICE_STATUS[i.status] ?? { label: i.status, tone: "neutral" },
          href: invoiceHref(i.shortUrl),
        };
      })}
    />
  );
}
